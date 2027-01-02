from decimal import Decimal
from io import BytesIO

import pdfplumber
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.test import RequestFactory, TestCase, override_settings
from rest_framework.test import force_authenticate

from apps.bikes.models import Bike
from apps.bookings.models import Booking, EstimateLineItem
from apps.bookings.services import BookingService
from apps.mechanics.models import MechanicProfile
from apps.payments.models import Payment
from apps.payments.pdf_reports import _inr, amount_in_words, build_invoice_pdf, build_payment_history_report
from apps.payments.services import PaymentService
from apps.payments.views import InvoiceDownloadView

User = get_user_model()


class PdfReportTests(TestCase):
    def setUp(self):
        self.customer = User.objects.create_user(
            email="pdf-test@demo.com",
            password="x",
            role=User.Role.CUSTOMER,
            first_name="Test",
            last_name="User",
            phone="9000000099",
        )
        self.bike = Bike.objects.create(
            owner=self.customer,
            brand="Honda",
            model="Activa",
            year=2022,
            registration_number="TN01XX0001",
        )
        self.booking = Booking.objects.create(
            booking_number="BS-PDF-TEST",
            customer=self.customer,
            bike=self.bike,
            service_type=Booking.ServiceType.OIL_CHANGE,
            issue_description="Oil change",
            status=Booking.Status.CLOSED,
            address_line="Adyar",
            city="Chennai",
            latitude=Decimal("13.006000"),
            longitude=Decimal("80.257000"),
            labour_amount=Decimal("249.00"),
            parts_amount=Decimal("320.00"),
            gst_amount=Decimal("102.42"),
            platform_fee=Decimal("29.00"),
            total_amount=Decimal("700.42"),
        )
        self.payment = Payment.objects.create(
            booking=self.booking,
            customer=self.customer,
            amount=Decimal("700.42"),
            purpose=Payment.Purpose.FINAL,
            status=Payment.Status.CAPTURED,
            razorpay_order_id="order_test_1",
            razorpay_payment_id="pay_test_1",
            invoice_number="INV-BS-PDF-TEST",
        )

    def test_invoice_pdf_starts_with_pdf_header(self):
        data = build_invoice_pdf(self.payment)
        self.assertTrue(data.startswith(b"%PDF"))
        self.assertGreater(len(data), 2000)

    def test_generate_invoice_pdf_saves_file(self):
        PaymentService.generate_invoice_pdf(self.payment)
        self.assertTrue(self.payment.invoice_pdf.name)
        self.payment.invoice_pdf.open("rb")
        content = self.payment.invoice_pdf.read(4)
        self.assertEqual(content, b"%PDF")

    def test_history_report_pdf(self):
        data = build_payment_history_report(
            customer_name="Test User",
            customer_email="pdf-test@demo.com",
            payments=[self.payment],
        )
        self.assertTrue(data.startswith(b"%PDF"))

    def test_invoice_download_accepts_pdf_header(self):
        PaymentService.generate_invoice_pdf(self.payment)
        factory = RequestFactory()
        req = factory.get(
            f"/api/v1/payments/{self.payment.id}/invoice/",
            HTTP_ACCEPT="application/pdf",
        )
        force_authenticate(req, user=self.customer)
        resp = InvoiceDownloadView.as_view()(req, payment_id=self.payment.id)
        self.assertEqual(resp.status_code, 200)


@override_settings(BUSINESS={**settings.BUSINESS, "gstin": "", "pan": ""})
class BillContentTests(TestCase):
    """What the customer reads on the bill must match what he was charged."""

    def setUp(self):
        self.customer = User.objects.create_user(
            email="bill@demo.com", password="x", role=User.Role.CUSTOMER,
            first_name="Arun", last_name="Kumar <VIP> & Sons", phone="9000000098",
        )
        owner = User.objects.create_user(
            email="bill-mech@demo.com", password="x", role=User.Role.MECHANIC,
            first_name="Suresh", last_name="M", phone="9000000097",
        )
        mechanic = MechanicProfile.objects.create(
            user=owner, upi_display_name="Suresh M BikeCare", upi_id="suresh@upi",
            service_areas=["Adyar"], experience_years=8,
        )
        bike = Bike.objects.create(
            owner=self.customer, brand="Hero", model="Splendor", year=2021, registration_number="TN03V3731"
        )
        self.booking = Booking.objects.create(
            booking_number="BS-BILL", customer=self.customer, bike=bike, mechanic=mechanic,
            service_type=Booking.ServiceType.BRAKE, issue_description="Noise", status=Booking.Status.CLOSED,
            service_mode=Booking.ServiceMode.PICKUP, address_line="Velachery", pincode="600042",
            latitude=Decimal("13"), longitude=Decimal("80"),
            pickup_fee=Decimal("50"), pickup_distance_km=Decimal("9.10"), drop_fee=Decimal("50"),
            discount_amount=Decimal("20"),
        )
        self.item("labour", "Brake shoes / pads", 1, "150")
        self.item("part", "Parts — Brake shoes / pads", 2, "210")
        self.item("part", "Not wanted", 1, "999").delete()
        BookingService.recalculate_totals(self.booking)

    def item(self, kind, name, quantity, price):
        return EstimateLineItem.objects.create(
            booking=self.booking, item_type=kind, description=name, quantity=quantity,
            unit_price=Decimal(price), total_price=Decimal(price) * quantity,
        )

    def pay(self, amount, purpose=Payment.Purpose.FINAL, method=Payment.Method.UPI_GPAY):
        return Payment.objects.create(
            booking=self.booking, customer=self.customer, amount=Decimal(amount), purpose=purpose,
            method=method, status=Payment.Status.CAPTURED,
            invoice_number=f"INV-{Payment.objects.count() + 1}",
        )

    def text(self, payment):
        with pdfplumber.open(BytesIO(build_invoice_pdf(payment))) as pdf:
            return " ".join(" ".join(page.extract_text() for page in pdf.pages).split())

    def test_bill_lists_everything_and_adds_up(self):
        self.pay("50", Payment.Purpose.ADVANCE)
        # 150 + 420 + 50 + 50 = 670, GST 120.60, no platform fee, discount 20
        self.assertEqual(self.booking.total_amount, Decimal("770.60"))
        text = self.text(self.pay("720.60"))
        for part in (
            "Service bill", "Arun Kumar <VIP> & Sons", "9000000098", "Suresh M BikeCare", "Splendor", "TN03V3731",
            "2 Brake shoes / pads 998714 1 ₹150.00 ₹150.00", "1 Brake shoes / pads 8714 2 ₹210.00 ₹420.00",
            "Pickup from your place (9.10 km)", "Return to your place", "Subtotal ₹670.00", "GST (18%) ₹120.60",
            "Platform fee ₹0.00", "Discount -₹20.00", "Total ₹770.60", "Paid ₹770.60", "Balance ₹0.00",
            "UPI, Google Pay", "Seven hundred and seventy rupees and sixty paise only",
        ):
            self.assertIn(part, text)
        for private in ("Not wanted", "Razorpay", "GSTIN", "9000000097", "suresh@upi"):
            self.assertNotIn(private, text)

    def test_registered_business_gets_a_tax_invoice(self):
        with override_settings(BUSINESS={**settings.BUSINESS, "gstin": "33TESTGSTIN"}):
            text = self.text(self.pay("770.60"))
        for part in ("Tax invoice", "GSTIN 33TESTGSTIN", "CGST (9%) ₹60.30", "SGST (9%) ₹60.30"):
            self.assertIn(part, text)

    def test_a_fee_charged_earlier_still_shows(self):
        self.booking.platform_fee = Decimal("33.50")
        self.booking.total_amount += Decimal("33.50")
        self.booking.save()
        self.assertIn("Platform fee ₹33.50", self.text(self.pay("804.10")))

    def test_advance_is_a_receipt(self):
        text = self.text(self.pay("50", Payment.Purpose.ADVANCE))
        self.assertIn("Advance receipt", text)
        self.assertIn("₹50.00", text)
        self.assertNotIn("Subtotal", text)

    def test_cancelled_booking_says_what_the_money_was_for(self):
        self.booking.estimate_items.all().delete()
        self.item("other", "Cancellation fee", 1, "99")
        Booking.objects.filter(pk=self.booking.pk).update(
            cancellation_fee=99, pickup_fee=0, drop_fee=0, discount_amount=0, labour_amount=0, parts_amount=0,
            gst_amount=0, total_amount=99, status=Booking.Status.CANCELLED,
        )
        self.booking.refresh_from_db()
        text = self.text(self.pay("99"))
        for part in ("Cancellation bill", "Cancellation fee 1 ₹99.00 ₹99.00", "Total ₹99.00"):
            self.assertIn(part, text)

    def test_download_is_never_the_old_file(self):
        payment = self.pay("770.60")
        payment.invoice_pdf.save("old.pdf", ContentFile(b"%PDF old"), save=True)
        self.addCleanup(payment.invoice_pdf.delete, save=False)
        request = RequestFactory().get("/", HTTP_ACCEPT="application/pdf")
        force_authenticate(request, user=self.customer)
        response = InvoiceDownloadView.as_view()(request, payment_id=payment.id)
        self.assertGreater(len(response.content), 2000)

    def test_rupees_and_words(self):
        self.assertEqual(_inr(Decimal("1234567.5")), "₹12,34,567.50")
        self.assertEqual(_inr(-20), "-₹20.00")
        self.assertEqual(amount_in_words(Decimal("125000.05")), "One lakh twenty five thousand rupees and five paise only")
