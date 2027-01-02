"""Shop owner portal: stock, offers, returning customers, sales history and import."""

from datetime import timedelta
from decimal import Decimal
from importlib import import_module

import pytest
from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from apps.mechanics.models import MechanicProfile
from apps.parts.models import (
    PartCategory,
    PartProduct,
    PartShop,
    ShopInventoryItem,
    ShopOwnerProfile,
    ShopSale,
    ShopStock,
)

pytestmark = pytest.mark.django_db
URL = "/api/v1/parts/shop/"
User = get_user_model()


def make_shop(name):
    user = User.objects.create_user(email=f"{name}@shop.com", password="x", role="shop_owner", first_name=name)
    shop = PartShop.objects.create(name=name, address_line="Adyar", latitude=13, longitude=80)
    ShopOwnerProfile.objects.create(user=user, shop=shop, approval_status="approved")
    client = APIClient()
    client.force_authenticate(user)
    client.shop = shop
    return client


@pytest.fixture
def owner():
    return make_shop("one")


@pytest.fixture
def mechanic():
    user = User.objects.create_user(
        email="m@shop.com", password="x", role="mechanic", first_name="Suresh", last_name="M", phone="9000000001"
    )
    return MechanicProfile.objects.create(user=user, approval_status="approved")


def add(client, sku="A1", name="Brake pad", price="100", quantity=10):
    body = {"sku": sku, "name": name, "price": price, "quantity": quantity, "unit": "piece"}
    done = client.post(f"{URL}inventory/", body, format="json")
    assert done.status_code in (200, 201), done.data
    return ShopInventoryItem.objects.get(pk=done.data["id"])


def sell(client, item, quantity=1, **who):
    body = {
        "sale_type": "mechanic" if "mechanic_id" in who else "walk_in",
        "payment_method": "cash",
        "lines": [{"product_id": item.product_id, "quantity": quantity}],
        **who,
    }
    return client.post(f"{URL}sales/", body, format="json")


def numbers(client):
    """Quantity in the SKU catalog, and in the stock list that sales use."""
    catalog = {row["sku"]: row["quantity"] for row in client.get(f"{URL}inventory/").data}
    stock = {row["sku"]: row["quantity"] for row in client.get(f"{URL}stock/").data}
    assert catalog == stock
    return stock


def test_sold_stock_stays_sold(owner):
    item = add(owner)
    sale = sell(owner, item, 4)
    assert sale.status_code == 201
    assert numbers(owner) == {"A1": 6}
    assert numbers(owner) == {"A1": 6}  # opening the page again changes nothing
    assert owner.delete(f"{URL}sales/{sale.data['id']}/").status_code == 204
    assert numbers(owner) == {"A1": 10}


def test_both_lists_can_be_edited(owner):
    item = add(owner)
    row = owner.get(f"{URL}stock/").data[0]
    assert owner.patch(f"{URL}stock/{row['id']}/", {"quantity": 3, "price": "90"}, format="json").status_code == 200
    assert numbers(owner) == {"A1": 3}
    item.refresh_from_db()
    assert item.price == Decimal("90")
    assert owner.patch(f"{URL}inventory/{item.id}/", {"quantity": 8}, format="json").status_code == 200
    assert numbers(owner) == {"A1": 8}
    assert owner.patch(f"{URL}stock/{row['id']}/", {"quantity": -1}, format="json").status_code == 400


def test_same_product_on_two_lines_cannot_oversell(owner):
    item = add(owner, quantity=5)
    line = {"product_id": item.product_id, "quantity": 3}
    sale = owner.post(f"{URL}sales/", {"sale_type": "walk_in", "lines": [line, line]}, format="json")
    assert sale.status_code == 400
    assert numbers(owner) == {"A1": 5}


def test_two_shops_with_one_sku_do_not_mix(owner):
    add(owner, name="Brake pad")
    other = make_shop("two")
    add(other, name="Horn", quantity=2)
    add(owner, sku="A10", name="Oil")
    names = [row["product"]["name"] for row in owner.get(f"{URL}stock/").data]
    assert sorted(names) == ["Brake pad", "Oil"]
    assert numbers(other) == {"A1": 2}


def test_old_shared_products_are_separated(owner):
    """Data from before the fix: one product row used by two shops."""
    other = make_shop("two")
    category = PartCategory.objects.create(name="Shop import", code="shop_import")
    product = PartProduct.objects.create(category=category, name="Horn", search_tags="sku:A1,horn")
    longer = PartProduct.objects.create(category=category, name="Oil", search_tags="sku:A10,oil")
    for client, name in ((owner, "Brake pad"), (other, "Horn")):
        ShopStock.objects.create(shop=client.shop, product=product, price=10, quantity=4)
        ShopInventoryItem.objects.create(
            shop=client.shop, sku="A1", name=name, price=10, quantity=4, unit="piece"
        )
    ShopStock.objects.create(shop=owner.shop, product=longer, price=10, quantity=1)
    import_module("apps.parts.migrations.0008_shop_offers_and_stock_link").link_products(django_apps, None)
    first, second = ShopInventoryItem.objects.order_by("id")
    assert first.product == product and second.product != product
    assert ShopStock.objects.get(shop=other.shop).product == second.product
    assert ShopStock.objects.filter(shop=owner.shop).count() == 2


def rule(client, **body):
    return client.post(f"{URL}discounts/", {"name": "Offer", "discount_percent": "10", **body}, format="json")


def test_discount_must_be_possible(owner, mechanic):
    for wrong in ("150", "0", "-5"):
        assert rule(owner, discount_percent=wrong).status_code == 400
    assert rule(owner, audience="customer", mechanic=mechanic.id).status_code == 400


def test_only_paid_purchases_earn_the_offer(owner, mechanic):
    item = add(owner)
    assert rule(owner, min_purchase_count=1).status_code == 201
    unpaid = sell(owner, item, mechanic_id=mechanic.id, payment_method="account")
    assert sell(owner, item, mechanic_id=mechanic.id, payment_method="account").data["discount_amount"] == "0.00"
    owner.patch(f"{URL}sales/{unpaid.data['id']}/", {"payment_method": "gpay"}, format="json")
    assert sell(owner, item, mechanic_id=mechanic.id).data["discount_amount"] == "10.00"
    stats = owner.get(f"{URL}mechanics/{mechanic.id}/stats/").data
    assert (stats["purchase_count"], stats["total_spend"], stats["unpaid"]) == (2, "190.00", "100.00")


def test_returning_customer_is_recognised_and_gets_the_offer(owner, mechanic):
    item = add(owner)
    rule(owner, audience="customer", min_purchase_count=1, min_total_spend="100")
    assert sell(owner, item, customer_name="Ravi", customer_phone="+91 98765 01234").data["discount_amount"] == "0.00"

    found = owner.get(f"{URL}customers/lookup/", {"phone": "098765 01234"}).data
    assert found["returning"] is True and found["name"] == "Ravi"
    assert (found["purchase_count"], found["total_spend"], found["discount_percent"]) == (1, "100.00", "10.00")

    again = sell(owner, item, customer_phone="9876501234").data
    assert (again["customer_name"], again["discount_amount"], again["total"]) == ("Ravi", "10.00", "90.00")
    # No phone, no offer. And a rule for customers is not for mechanics.
    assert sell(owner, item, customer_name="Ravi").data["discount_amount"] == "0.00"
    sell(owner, item, mechanic_id=mechanic.id)
    assert sell(owner, item, mechanic_id=mechanic.id).data["discount_amount"] == "0.00"


def test_customers_of_another_shop_stay_unknown(owner):
    sell(owner, add(owner), customer_name="Ravi", customer_phone="9876501234")
    found = make_shop("two").get(f"{URL}customers/lookup/", {"phone": "9876501234"}).data
    assert found["returning"] is False and found["name"] == ""


def test_wrong_phone_is_refused(owner):
    assert owner.get(f"{URL}customers/lookup/", {"phone": "123"}).status_code == 400
    assert sell(owner, add(owner), customer_phone="123").status_code == 400


def test_history_search_filters_and_totals(owner, mechanic):
    item = add(owner, quantity=50)
    sell(owner, item, customer_name="Ravi", customer_phone="9876501234")
    sell(owner, item, 2, customer_name="Ravi K", customer_phone="9876501234", payment_method="account")
    sell(owner, item, 3, mechanic_id=mechanic.id)
    old = sell(owner, item, customer_name="Old")
    ShopSale.objects.filter(pk=old.data["id"]).update(created_at=timezone.now() - timedelta(days=30))


    def find(**params):
        data = owner.get(f"{URL}sales/history/", params).data
        return data["count"], data["paid_total"], data["unpaid_total"]

    assert find() == (4, "500.00", "200.00")
    assert find(q="ravi") == (2, "100.00", "200.00")
    assert find(q="98765 01234") == (2, "100.00", "200.00")
    assert find(q="Suresh M") == (1, "300.00", "0.00")
    assert find(type="mechanic") == (1, "300.00", "0.00")
    assert find(status="pending") == (1, "0.00", "200.00")
    assert find(phone="9876501234", status="paid") == (1, "100.00", "0.00")
    assert find(mechanic=mechanic.id) == (1, "300.00", "0.00")
    week_ago = (timezone.localdate() - timedelta(days=7)).isoformat()
    assert find(**{"from": week_ago})[0] == 3
    assert find(to=week_ago)[0] == 1
    assert owner.get(f"{URL}sales/history/", {"from": "soon"}).status_code == 400

    summary = owner.get(f"{URL}sales/summary/").data
    assert summary == {"sales_count": 4, "sales_this_week": 3, "revenue": "500.00", "unpaid": "200.00"}

    buyers = owner.get(f"{URL}buyers/").data
    assert [(b["name"], b["purchases"], b["spent"], b["unpaid"]) for b in buyers] == [
        ("Suresh M", 1, "300.00", "0.00"),
        ("Ravi K", 2, "100.00", "200.00"),
    ]


def test_history_pages(owner):
    item = add(owner, quantity=50)
    for _ in range(21):
        sell(owner, item)
    second = owner.get(f"{URL}sales/history/", {"page": 2}).data
    assert (second["pages"], len(second["results"])) == (2, 1)


CSV = b"code,item name,rate,qty,uom\nA1,Brake pad,120,5,piece\nB2,Oil,abc,2.5,1L\n,Chain,900,3,piece\nC3,Horn,99,7,piece\n"


def upload(client, data=CSV):
    done = client.post(f"{URL}inventory/import/", {"file": SimpleUploadedFile("s.csv", data)}, format="multipart")
    assert done.status_code == 201, done.data
    return done.data


def submit(client, job, **body):
    return client.post(f"{URL}inventory/import/{job['id']}/submit/", body, format="json")


def test_wrong_rows_are_shown_and_good_rows_are_saved(owner):
    job = upload(owner)
    errors = [row.get("error") for row in job["preview_rows"]]
    assert errors == [
        None,
        'Price "abc" is not a number, quantity "2.5" must be a whole number, 0 or more',
        "SKU is missing",
        None,
    ]
    assert job["preview_rows"][1]["price"] == "abc"  # shown as typed, ready to correct
    rows = job["preview_rows"]
    rows[1].update(price="320", quantity=2)
    done = submit(owner, job, rows=rows).data
    assert (done["rows_imported"], done["rows_failed"]) == (3, 1)
    assert done["error_details"] == [{"row": 4, "sku": "", "error": "SKU is missing"}]
    assert numbers(owner) == {"A1": 5, "B2": 2, "C3": 7}


def test_import_with_only_wrong_rows_stays_open(owner):
    job = upload(owner, b"sku,name,price,quantity,unit\nA1,Pad,x,1,piece\n")
    assert submit(owner, job).status_code == 400
    job["preview_rows"][0]["price"] = "10"
    assert submit(owner, job, rows=job["preview_rows"]).data["rows_imported"] == 1


@pytest.mark.parametrize("mode, quantity", [("replace", 5), ("add", 15)])
def test_import_replaces_or_adds(owner, mode, quantity):
    add(owner, quantity=10)
    submit(owner, upload(owner), mode=mode)
    assert numbers(owner)["A1"] == quantity


def read_lines(*lines):
    from apps.parts.inventory_document_extract import _parse_text_lines

    return [(r["sku"], r["name"], r["price"], r["quantity"], r["unit"]) for r in _parse_text_lines("\n".join(lines), 0.7)]


def test_photo_text_is_split_correctly():
    assert read_lines(
        "PRICE LIST",
        "SKU Name Price Oty Unit",
        "TEST-IMG-01 Air filter foam 145 22 piece",
        "BAT-5 Battery 12V 5Ah Rs.1,350.50 7 piece",
        "OIL-1 Engine oil 20W50 345/- 30 1L",
        "TEST-02 Petrol tap 210 9",
        "Phone 9876501234",
    ) == [
        ("TEST-IMG-01", "Air filter foam", Decimal("145.00"), 22, "piece"),
        ("BAT-5", "Battery 12V 5Ah", Decimal("1350.50"), 7, "piece"),
        ("OIL-1", "Engine oil 20W50", Decimal("345.00"), 30, "1L"),
        ("TEST-02", "Petrol tap", Decimal("210.00"), 9, "piece"),
    ]
    assert read_lines("Code Item Qty Rate", "A1 Horn 4 99")[0][2:4] == (Decimal("99.00"), 4)


def test_photo_without_the_reader_says_what_to_do(owner, monkeypatch):
    import pytesseract

    def missing(*args, **kwargs):
        raise pytesseract.TesseractNotFoundError()

    monkeypatch.setattr(pytesseract, "image_to_string", missing)
    from io import BytesIO

    from PIL import Image

    photo = BytesIO()
    Image.new("RGB", (20, 20)).save(photo, "PNG")
    done = owner.post(
        f"{URL}inventory/import/", {"file": SimpleUploadedFile("p.png", photo.getvalue())}, format="multipart"
    )
    assert "Use Excel, CSV or PDF for now" in str(done.data)


def excel(*rows):
    from io import BytesIO

    from openpyxl import Workbook

    book = Workbook()
    for row in rows:
        book.active.append(row)
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def upload_as(client, name, data):
    return client.post(f"{URL}inventory/import/", {"file": SimpleUploadedFile(name, data)}, format="multipart")


def test_title_above_the_column_names(owner):
    data = excel(["Velachery Spares"], ["Stock on 1 Jan 2027"], [], ["Part No", "Particulars", "MRP", "Closing Stock", "UOM"],
                 [1001.0, "Horn", 99, 4, "piece"])
    done = upload_as(owner, "s.xlsx", data).data
    assert done["status"] == "pending_review"
    row = done["preview_rows"][0]
    assert (row["sku"], row["name"], row["price"], row["quantity"]) == ("1001", "Horn", "99.00", 4)


@pytest.mark.parametrize("data", [
    b"sku;name;price;quantity;unit\nA1;Horn 5,5;99;4;piece\n",
    "sku\tname\tprice\tquantity\tunit\nA1\tHorn 5,5\t99\t4\tpiece\n".encode("utf-16"),
])
def test_csv_with_other_separators(owner, data):
    row = upload_as(owner, "s.csv", data).data["preview_rows"][0]
    assert (row["sku"], row["name"], row["quantity"]) == ("A1", "Horn 5,5", 4)


UNKNOWN = b"My shop\nItem details,Shelf price,Pieces left\nHorn 12V,99,4\nClutch cable,185,x\n"


def choose(client, job, **body):
    return client.post(f"{URL}inventory/import/{job['id']}/columns/", body, format="json")


def test_unknown_columns_are_asked_once_and_remembered(owner):
    job = upload_as(owner, "s.csv", UNKNOWN).data
    assert job["status"] == "uploaded"
    assert job["extraction_metadata"]["samples"] == {"Item details": "Horn 12V", "Shelf price": "99", "Pieces left": "4"}
    columns = {"sku": "__from_name__", "name": "Item details", "price": "Shelf price", "quantity": "Pieces left"}
    assert choose(owner, job, columns=columns).data["detail"] == "Choose the column for unit"
    twice = {**columns, "unit": "__same_unit__", "quantity": "Shelf price"}
    assert choose(owner, job, columns=twice).status_code == 400
    done = choose(owner, job, columns={**columns, "unit": "__same_unit__"}, unit="pair").data
    assert [(r["sku"], r["unit"], bool(r.get("error"))) for r in done["preview_rows"]] == [
        ("HORN-12V", "pair", False),
        ("CLUTCH-CABLE", "pair", True),
    ]
    assert submit(owner, done).data["rows_imported"] == 1
    # The next file needs no question, and finds the same item by the same code.
    again = upload_as(owner, "s2.csv", UNKNOWN).data
    assert again["status"] == "pending_review" and again["preview_rows"][0]["unit"] == "pair"
    # Another shop does not get this shop's choice.
    assert upload_as(make_shop("two"), "s.csv", UNKNOWN).data["status"] == "uploaded"


def test_another_shop_cannot_choose_or_open_the_file(owner):
    from apps.core.media_views import public_media
    from django.http import Http404
    from django.test import RequestFactory

    job = upload_as(owner, "s.csv", UNKNOWN).data
    other = make_shop("two")
    assert choose(other, job, columns={}).status_code == 404
    link = job["source_file_url"]
    assert b"".join(owner.get(link).streaming_content) == UNKNOWN
    assert other.get(link).status_code == 404
    assert APIClient().get(link).status_code == 401
    customer, admin = APIClient(), APIClient()
    customer.force_authenticate(User.objects.create_user(email="c@x.com", password="x", role="customer"))
    admin.force_authenticate(User.objects.create_user(email="a@x.com", password="x", role="admin"))
    assert customer.get(link).status_code == 403
    assert admin.get(link).status_code == 200
    with pytest.raises(Http404):
        public_media(RequestFactory().get("/"), "shop_inventory_imports/2027/01/s.csv")


def test_waiting_upload_can_be_cancelled(owner):
    job = upload_as(owner, "s.csv", UNKNOWN).data
    assert owner.delete(f"{URL}inventory/import/{job['id']}/").status_code == 204


def test_cancelled_choice_is_forgotten(owner):
    job = upload_as(owner, "s.csv", UNKNOWN).data
    wrong = {"sku": "__from_name__", "name": "Shelf price", "price": "Pieces left", "quantity": "Item details", "unit": "__same_unit__"}
    assert choose(owner, job, columns=wrong).status_code == 200
    owner.delete(f"{URL}inventory/import/{job['id']}/")
    assert upload_as(owner, "s.csv", UNKNOWN).data["status"] == "uploaded"
