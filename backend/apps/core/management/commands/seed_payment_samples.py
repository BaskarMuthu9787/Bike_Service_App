"""Create demo payment history with PDF invoices for customer@demo.com."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.bikes.models import Bike
from apps.bookings.models import Booking
from apps.mechanics.models import MechanicProfile
from apps.payments.models import Payment
from apps.payments.services import PaymentService

User = get_user_model()

SAMPLES = [
    {
        "service_type": Booking.ServiceType.GENERAL,
        "issue": "Periodic service — oil, filters, chain lube",
        "labour": Decimal("499.00"),
        "parts": Decimal("420.00"),
        "platform": Decimal("29.00"),
        "discount": Decimal("50.00"),
        "purpose": Payment.Purpose.FINAL,
        "days_ago": 45,
    },
    {
        "service_type": Booking.ServiceType.PUNCTURE,
        "issue": "Rear tubeless puncture at T Nagar",
        "labour": Decimal("149.00"),
        "parts": Decimal("80.00"),
        "platform": Decimal("19.00"),
        "discount": Decimal("0.00"),
        "purpose": Payment.Purpose.FINAL,
        "days_ago": 28,
    },
    {
        "service_type": Booking.ServiceType.BATTERY,
        "issue": "Battery replacement — weak cranking",
        "labour": Decimal("399.00"),
        "parts": Decimal("1850.00"),
        "platform": Decimal("39.00"),
        "discount": Decimal("100.00"),
        "purpose": Payment.Purpose.ADVANCE,
        "days_ago": 12,
    },
    {
        "service_type": Booking.ServiceType.BRAKE,
        "issue": "Front brake pads worn; noise on braking",
        "labour": Decimal("349.00"),
        "parts": Decimal("680.00"),
        "platform": Decimal("29.00"),
        "discount": Decimal("0.00"),
        "purpose": Payment.Purpose.FINAL,
        "days_ago": 5,
    },
]


class Command(BaseCommand):
    help = "Seed sample captured payments and GST-style invoice PDFs for demo customer"

    def handle(self, *args, **options):
        from django.conf import settings

        customer = User.objects.filter(email="customer@demo.com").first()
        if not customer:
            self.stderr.write("Run seed_data first — customer@demo.com missing")
            return

        mechanic = MechanicProfile.objects.filter(user__email="mechanic@demo.com").first()
        bike, _ = Bike.objects.get_or_create(
            owner=customer,
            registration_number="TN09HN9373",
            defaults={
                "brand": "KTM",
                "model": "24FFD",
                "year": 2024,
                "fuel_type": "petrol",
            },
        )

        gst_pct = Decimal(str(getattr(settings, "GST_PERCENT", 18)))
        created = 0

        for i, sample in enumerate(SAMPLES, start=1):
            suffix = f"SAMPLE{i:02d}"
            booking_number = f"BS-DEMO-{suffix}"
            booking, made = Booking.objects.get_or_create(
                booking_number=booking_number,
                defaults={
                    "customer": customer,
                    "bike": bike,
                    "mechanic": mechanic,
                    "service_type": sample["service_type"],
                    "issue_description": sample["issue"],
                    "status": Booking.Status.CLOSED,
                    "address_line": "Velachery Main Road",
                    "city": "Chennai",
                    "pincode": "600042",
                    "latitude": Decimal("12.976976"),
                    "longitude": Decimal("80.217758"),
                    "labour_amount": sample["labour"],
                    "parts_amount": sample["parts"],
                    "platform_fee": sample["platform"],
                    "discount_amount": sample["discount"],
                    "created_by": customer,
                },
            )
            if not made:
                continue

            sub = sample["labour"] + sample["parts"] + sample["platform"] - sample["discount"]
            gst = (sub * gst_pct / Decimal("100")).quantize(Decimal("0.01"))
            total = sub + gst
            booking.gst_amount = gst
            booking.total_amount = total
            if sample["purpose"] == Payment.Purpose.ADVANCE:
                paid = (total * Decimal("0.3")).quantize(Decimal("0.01"))
                booking.advance_paid = paid
            else:
                paid = total
                booking.advance_paid = paid
            booking.paid_at = timezone.now()
            booking.save(
                update_fields=[
                    "gst_amount",
                    "total_amount",
                    "advance_paid",
                    "paid_at",
                    "updated_at",
                ]
            )

            payment = Payment.objects.create(
                booking=booking,
                customer=customer,
                amount=paid,
                purpose=sample["purpose"],
                status=Payment.Status.CAPTURED,
                razorpay_order_id=f"order_demo_{suffix}",
                razorpay_payment_id=f"pay_demo_{suffix}",
                razorpay_signature="dev",
                invoice_number=f"INV-{booking_number}",
                created_by=customer,
            )
            PaymentService.generate_invoice_pdf(payment)
            created += 1
            self.stdout.write(f"  {payment.invoice_number} - INR {payment.amount}")

        self.stdout.write(self.style.SUCCESS(f"Created {created} sample payment(s) with PDF invoices"))
