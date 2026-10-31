from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import RequestFactory, TestCase
from rest_framework.test import force_authenticate

from apps.bikes.models import Bike
from apps.bookings.models import Booking
from apps.payments.models import Payment
from apps.payments.pdf_reports import build_invoice_pdf, build_payment_history_report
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
