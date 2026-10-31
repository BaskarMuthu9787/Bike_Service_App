from decimal import Decimal

from django.core.management.base import BaseCommand

from apps.parts.models import PartCategory, PartProduct, PartShop, ShopStock

SHOPS = [
    ("Velachery Spares", "Velachery Main Rd", 12.9815, 80.2180, "9444010001"),
    ("T Nagar Bike Parts", "Usman Rd", 13.0418, 80.2341, "9444010002"),
    ("Adyar Two Wheeler", "LB Rd", 13.0067, 80.2572, "9444010003"),
    ("Anna Nagar Motors", "2nd Ave", 13.0850, 80.2101, "9444010004"),
    ("Mylapore Oil House", "Kutchery Rd", 13.0339, 80.2619, "9444010005"),
]

PRODUCTS = [
    ("engine_oil", "10W40 Mineral Engine Oil", "Castrol", "1L", "engine oil,10w40,mineral"),
    ("engine_oil", "20W50 Engine Oil", "Shell", "1L", "engine oil,20w50"),
    ("brake", "Brake Shoes Front", "TVS", "pair", "brake,shoes,front"),
    ("brake", "Brake Pads Set", "Bosch", "set", "brake,pads"),
    ("chain", "Chain Lube Spray", "3M", "400ml", "chain,lube"),
    ("battery", "Bike Battery 12V 5Ah", "Exide", "unit", "battery,12v"),
    ("oil_change", "Oil Filter", "Mann", "unit", "filter,oil"),
]

# (shop_index, product_index, price, qty) — varied prices for comparison
STOCK = [
    (0, 0, 320, 8),
    (1, 0, 299, 12),
    (2, 0, 350, 4),
    (3, 0, 310, 6),
    (4, 0, 285, 10),
    (0, 1, 340, 5),
    (1, 1, 365, 3),
    (2, 2, 450, 15),
    (3, 2, 420, 8),
    (4, 2, 480, 6),
    (0, 3, 550, 4),
    (1, 3, 520, 7),
    (2, 4, 199, 20),
    (3, 5, 1299, 2),
    (4, 5, 1199, 3),
    (1, 6, 89, 25),
]


class Command(BaseCommand):
    help = "Seed spare parts shops and stock for Chennai pilot"

    def handle(self, *args, **options):
        categories = {}
        for code, name in [
            ("engine_oil", "Engine oil"),
            ("brake", "Brake"),
            ("chain", "Chain"),
            ("battery", "Battery"),
            ("oil_change", "Oil & filters"),
        ]:
            cat, _ = PartCategory.objects.update_or_create(
                code=code,
                defaults={"name": name, "description": f"{name} for two-wheelers"},
            )
            categories[code] = cat

        products = []
        for cat_code, name, brand, unit, tags in PRODUCTS:
            p, _ = PartProduct.objects.update_or_create(
                category=categories[cat_code],
                name=name,
                brand=brand,
                defaults={"unit": unit, "search_tags": tags},
            )
            products.append(p)

        shops = []
        for name, addr, lat, lng, phone in SHOPS:
            s, _ = PartShop.objects.update_or_create(
                name=name,
                defaults={
                    "address_line": addr,
                    "city": "Chennai",
                    "latitude": Decimal(str(lat)),
                    "longitude": Decimal(str(lng)),
                    "phone": phone,
                    "is_active": True,
                },
            )
            shops.append(s)

        for shop_i, prod_i, price, qty in STOCK:
            ShopStock.objects.update_or_create(
                shop=shops[shop_i],
                product=products[prod_i],
                defaults={"price": Decimal(str(price)), "quantity": qty},
            )

        self.stdout.write(self.style.SUCCESS(f"Seeded {len(shops)} shops, {len(products)} products"))
