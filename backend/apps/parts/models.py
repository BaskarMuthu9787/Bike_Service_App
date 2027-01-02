from django.conf import settings
from django.db import models

from apps.core.models import ActiveManager, TimeStampedModel


class PartCategory(TimeStampedModel):
    name = models.CharField(max_length=80, unique=True)
    code = models.SlugField(max_length=40, unique=True)
    description = models.TextField(blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        verbose_name_plural = "part categories"
        ordering = ["name"]

    def __str__(self):
        return self.name


class PartProduct(TimeStampedModel):
    category = models.ForeignKey(
        PartCategory,
        on_delete=models.PROTECT,
        related_name="products",
    )
    name = models.CharField(max_length=200, db_index=True)
    brand = models.CharField(max_length=80, blank=True)
    unit = models.CharField(max_length=40, blank=True, help_text="e.g. 1L, pair")
    search_tags = models.CharField(
        max_length=255,
        blank=True,
        help_text="Comma-separated keywords for fuzzy search",
    )

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["name"]
        indexes = [models.Index(fields=["name"])]

    def __str__(self):
        return f"{self.brand} {self.name}".strip()


class PartShop(TimeStampedModel):
    name = models.CharField(max_length=120)
    address_line = models.CharField(max_length=255)
    city = models.CharField(max_length=100, default="Chennai")
    pincode = models.CharField(max_length=10, blank=True)
    phone = models.CharField(max_length=20, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6)
    longitude = models.DecimalField(max_digits=9, decimal_places=6)
    is_active = models.BooleanField(default=True, db_index=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class ShopStock(TimeStampedModel):
    shop = models.ForeignKey(PartShop, on_delete=models.CASCADE, related_name="stock_items")
    product = models.ForeignKey(PartProduct, on_delete=models.CASCADE, related_name="shop_stock")
    price = models.DecimalField(max_digits=10, decimal_places=2)
    quantity = models.PositiveIntegerField(default=0)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        unique_together = [("shop", "product")]
        ordering = ["price"]
        verbose_name_plural = "shop stock"

    def __str__(self):
        return f"{self.shop.name} — {self.product.name} @ ₹{self.price}"


class ShopOwnerProfile(TimeStampedModel):
    class ApprovalStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        SUSPENDED = "suspended", "Suspended"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="shop_owner_profile",
    )
    shop = models.OneToOneField(
        PartShop,
        on_delete=models.CASCADE,
        related_name="owner_profile",
    )
    approval_status = models.CharField(
        max_length=20,
        choices=ApprovalStatus.choices,
        default=ApprovalStatus.PENDING,
        db_index=True,
    )
    rejection_reason = models.TextField(blank=True)

    objects = models.Manager()
    active = ActiveManager()

    def __str__(self):
        return f"Shop owner: {self.user} — {self.shop.name}"


class ShopDiscountRule(TimeStampedModel):
    """Offer for returning buyers at a shop: mechanics, walk-in customers, or both."""

    class Audience(models.TextChoices):
        MECHANIC = "mechanic", "Mechanics"
        CUSTOMER = "customer", "Walk-in customers"
        ALL = "all", "Mechanics and customers"

    shop = models.ForeignKey(PartShop, on_delete=models.CASCADE, related_name="discount_rules")
    mechanic = models.ForeignKey(
        "mechanics.MechanicProfile",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="shop_discount_rules",
        help_text="Empty = applies to all mechanics who meet thresholds",
    )
    audience = models.CharField(max_length=20, choices=Audience.choices, default=Audience.MECHANIC)
    name = models.CharField(max_length=80, blank=True)
    min_purchase_count = models.PositiveIntegerField(default=0)
    min_total_spend = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2)
    is_active = models.BooleanField(default=True, db_index=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["-discount_percent"]

    def __str__(self):
        target = self.mechanic_id or "all"
        return f"{self.shop.name} {self.discount_percent}% ({target})"


class ShopSale(TimeStampedModel):
    class SaleType(models.TextChoices):
        MECHANIC = "mechanic", "Mechanic"
        WALK_IN = "walk_in", "Walk-in customer"

    class PaymentStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"
        CANCELLED = "cancelled", "Cancelled"

    class PaymentMethod(models.TextChoices):
        CASH = "cash", "Cash"
        GPAY = "gpay", "GPay"
        PHONEPE = "phonepe", "PhonePe"
        PAYTM = "paytm", "Paytm"
        CARD = "card", "Card"
        ACCOUNT = "account", "On account"

    shop = models.ForeignKey(PartShop, on_delete=models.CASCADE, related_name="sales")
    sale_type = models.CharField(
        max_length=20,
        choices=SaleType.choices,
        default=SaleType.MECHANIC,
    )
    mechanic = models.ForeignKey(
        "mechanics.MechanicProfile",
        on_delete=models.PROTECT,
        related_name="shop_purchases",
        null=True,
        blank=True,
    )
    customer_name = models.CharField(max_length=120, blank=True)
    customer_phone = models.CharField(max_length=20, blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="recorded_shop_sales",
    )
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    notes = models.CharField(max_length=255, blank=True)
    payment_status = models.CharField(
        max_length=20,
        choices=PaymentStatus.choices,
        default=PaymentStatus.PENDING,
        db_index=True,
    )
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        blank=True,
        default="",
    )

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["shop", "customer_phone"], name="parts_sale_shop_phone_idx")]

    def __str__(self):
        return f"Sale {self.id} @ {self.shop.name}"


class ShopSaleLine(TimeStampedModel):
    sale = models.ForeignKey(ShopSale, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey(PartProduct, on_delete=models.PROTECT, related_name="sale_lines")
    quantity = models.PositiveIntegerField(default=1)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    line_total = models.DecimalField(max_digits=12, decimal_places=2)

    objects = models.Manager()
    active = ActiveManager()


class ShopInventoryItem(TimeStampedModel):
    """Shop-private catalog line (SKU scoped per shop; not visible to other shops)."""

    shop = models.ForeignKey(PartShop, on_delete=models.CASCADE, related_name="inventory_items")
    sku = models.CharField(max_length=80, db_index=True)
    name = models.CharField(max_length=200)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    quantity = models.PositiveIntegerField(default=0, help_text="Stock on hand")
    unit = models.CharField(max_length=40, help_text="Stock keeping unit e.g. piece, pair, 1L")
    extra_attributes = models.JSONField(default=dict, blank=True)
    product = models.ForeignKey(
        PartProduct,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="inventory_items",
        help_text="This shop's own product. Its ShopStock row holds the same price and quantity.",
    )

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        unique_together = [("shop", "sku")]
        ordering = ["sku"]
        verbose_name_plural = "shop inventory items"

    def __str__(self):
        return f"{self.shop.name} — {self.sku} {self.name}"


class ShopInventoryImport(TimeStampedModel):
    class Status(models.TextChoices):
        UPLOADED = "uploaded", "Uploaded"
        PENDING_REVIEW = "pending_review", "Pending review"
        PROCESSING = "processing", "Processing"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"

    shop = models.ForeignKey(PartShop, on_delete=models.CASCADE, related_name="inventory_imports")
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="shop_inventory_imports",
    )
    class SourceType(models.TextChoices):
        CSV = "csv", "CSV"
        XLSX = "xlsx", "Excel"
        PDF = "pdf", "PDF"
        IMAGE = "image", "Image"

    source_file = models.FileField(upload_to="shop_inventory_imports/%Y/%m/")
    original_filename = models.CharField(max_length=255, blank=True)
    source_type = models.CharField(
        max_length=10,
        choices=SourceType.choices,
        default=SourceType.CSV,
        db_index=True,
    )
    extraction_metadata = models.JSONField(default=dict, blank=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.UPLOADED,
        db_index=True,
    )
    rows_total = models.PositiveIntegerField(default=0)
    rows_imported = models.PositiveIntegerField(default=0)
    rows_failed = models.PositiveIntegerField(default=0)
    error_details = models.JSONField(default=list, blank=True)
    preview_rows = models.JSONField(default=list, blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["-created_at"]
