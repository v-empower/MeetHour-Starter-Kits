"""
The kit's data (SQLite in data/kit.sqlite): sessions, bookings, orders, webhook events and a small settings table.
Times are kept as ISO-8601 UTC strings with milliseconds (2026-12-30T10:00:00.000Z), exactly as the kit API answers.
Swap SQLite for your own database in starterkit/settings.py (DATABASES).
"""
from django.db import models

from . import timeutil


class Session(models.Model):
    """One meeting: a booked slot, a class, a webinar or a queue call (contract: Session)."""

    id = models.CharField(primary_key=True, max_length=32)
    title = models.CharField(max_length=200)
    kind = models.CharField(max_length=16)  # slot | group | webinar | queue
    starts_at = models.CharField(max_length=32, db_index=True)
    duration_min = models.IntegerField()
    capacity = models.IntegerField()
    status = models.CharField(max_length=16, default='scheduled')  # scheduled | live | ended
    created_at = models.CharField(max_length=32)
    # Never sent to browsers:
    meeting_id = models.CharField(max_length=128, null=True, blank=True, db_index=True)
    passcode = models.CharField(max_length=64, null=True, blank=True)
    demo_expires_at = models.CharField(max_length=40, null=True, blank=True)

    class Meta:
        ordering = ['starts_at']

    def starts_at_ms(self) -> int:
        return timeutil.ms(self.starts_at)

    def ends_at_ms(self) -> int:
        return self.starts_at_ms() + self.duration_min * 60_000

    def active_bookings(self):
        """Bookings that hold a place (all but cancelled)."""
        return self.bookings.exclude(status='cancelled')

    def to_public(self) -> dict:
        """What browsers and the mobile app see."""
        status = 'ended' if self.status == 'scheduled' and self.ends_at_ms() < timeutil.now_ms() else self.status
        return {
            'id': self.id,
            'title': self.title,
            'kind': self.kind,
            'startsAt': self.starts_at,
            'durationMin': self.duration_min,
            'capacity': self.capacity,
            'seatsLeft': max(0, self.capacity - self.active_bookings().count()),
            'status': status,
            'hasMeeting': bool(self.meeting_id),
        }


class Booking(models.Model):
    """One guest's place in a session (contract: Booking). Only the hash of the guest's private link token is kept."""

    id = models.CharField(primary_key=True, max_length=32)
    session = models.ForeignKey(Session, on_delete=models.CASCADE, related_name='bookings')
    name = models.CharField(max_length=60)
    email = models.CharField(max_length=254, blank=True, default='')
    notes = models.TextField(blank=True, default='')
    status = models.CharField(max_length=16, db_index=True)  # booked | waiting | admitted | joined | left | cancelled
    # Paid bookings (use cases with payment.mode "booking"): none | unpaid | paid, amount in minor units (cents).
    payment_status = models.CharField(max_length=8, default='none')
    amount = models.IntegerField(null=True, blank=True)
    currency = models.CharField(max_length=3, null=True, blank=True)
    paid_at = models.CharField(max_length=32, null=True, blank=True)
    created_at = models.CharField(max_length=32)
    updated_at = models.CharField(max_length=32)
    token_hash = models.CharField(max_length=64)
    # The Stripe Checkout Session (never sent to clients).
    checkout_session_id = models.CharField(max_length=255, null=True, blank=True)

    class Meta:
        ordering = ['created_at']

    def to_public(self) -> dict:
        out = {
            'id': self.id,
            'sessionId': self.session_id,
            'name': self.name,
            'email': self.email,
            'notes': self.notes or '',
            'status': self.status,
            'paymentStatus': self.payment_status or 'none',
        }
        if self.payment_status in ('unpaid', 'paid'):
            out.update(amount=self.amount, currency=self.currency)
        out.update(createdAt=self.created_at, updatedAt=self.updated_at)
        if self.paid_at:
            out['paidAt'] = self.paid_at
        return out


class Order(models.Model):
    """One purchase of a product (live shopping, fundraising gifts), contract: Order. Only its token's hash is kept."""

    id = models.CharField(primary_key=True, max_length=32)
    product_id = models.CharField(max_length=64)
    product_name = models.CharField(max_length=200)
    quantity = models.IntegerField(default=1)
    amount = models.IntegerField()
    currency = models.CharField(max_length=3)
    buyer_name = models.CharField(max_length=60)
    buyer_email = models.CharField(max_length=254)
    status = models.CharField(max_length=8, default='unpaid')  # unpaid | paid
    created_at = models.CharField(max_length=32, db_index=True)
    paid_at = models.CharField(max_length=32, null=True, blank=True)
    token_hash = models.CharField(max_length=64)
    checkout_session_id = models.CharField(max_length=255, null=True, blank=True)

    class Meta:
        ordering = ['created_at']

    def to_public(self) -> dict:
        return {
            'id': self.id,
            'productId': self.product_id,
            'productName': self.product_name,
            'quantity': self.quantity,
            'amount': self.amount,
            'currency': self.currency,
            'buyerName': self.buyer_name,
            'buyerEmail': self.buyer_email,
            'status': self.status,
            'createdAt': self.created_at,
            'paidAt': self.paid_at,
        }


class WebhookEvent(models.Model):
    """A webhook received from Meet Hour (contract: WebhookEvent), stored after its signature was checked."""

    seq = models.BigAutoField(primary_key=True)
    event_id = models.CharField(max_length=128)
    type = models.CharField(max_length=64)
    meeting_id = models.CharField(max_length=128, blank=True, default='')
    received_at = models.CharField(max_length=32)
    verified = models.BooleanField(default=True)
    data = models.JSONField(null=True, blank=True)

    def to_public(self) -> dict:
        return {
            'id': self.event_id,
            'type': self.type,
            'meetingId': self.meeting_id,
            'receivedAt': self.received_at,
            'verified': self.verified,
            'data': self.data,
        }


class Setting(models.Model):
    """Small key/value store: "seeded" (when the demo data was added) and "conference" (the host's Meeting settings)."""

    key = models.CharField(primary_key=True, max_length=64)
    value = models.JSONField(null=True)

    @classmethod
    def read(cls, key: str, default=None):
        row = cls.objects.filter(key=key).first()
        return row.value if row else default

    @classmethod
    def write(cls, key: str, value) -> None:
        cls.objects.update_or_create(key=key, defaults={'value': value})

    @classmethod
    def forget(cls, key: str) -> None:
        cls.objects.filter(key=key).delete()
