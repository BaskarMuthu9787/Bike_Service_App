from django.conf import settings
from django.db import models
from django.db.models import Avg, Count

from apps.core.models import TimeStampedModel


class Review(TimeStampedModel):
    booking = models.OneToOneField("bookings.Booking", on_delete=models.CASCADE, related_name="review")
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reviews_given")
    mechanic = models.ForeignKey(
        "mechanics.MechanicProfile",
        on_delete=models.CASCADE,
        related_name="reviews",
    )
    rating = models.PositiveSmallIntegerField()
    comment = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        agg = self.mechanic.reviews.aggregate(avg=Avg("rating"), cnt=Count("id"))
        self.mechanic.rating_avg = round(agg["avg"] or 0, 2)
        self.mechanic.rating_count = agg["cnt"] or 0
        self.mechanic.save(update_fields=["rating_avg", "rating_count", "updated_at"])
