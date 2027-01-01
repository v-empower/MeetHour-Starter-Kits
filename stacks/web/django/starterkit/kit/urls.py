"""
The kit's pages, the kit API under /api/kit (contract/kit-api.md) and the webhook receivers. The web pages and the
mobile app both call the API. JSON in and out; errors are { error, message }.
"""
from django.urls import path, re_path

from . import api, views

ID = r'(?P<{}>[A-Za-z0-9_-]+)'

urlpatterns = [
    # Pages: they render the theme and texts; the interactive parts call the kit API from public/js/*.js.
    path('', views.home),
    path('book', views.book),
    re_path(rf'^visit/{ID.format("booking_id")}/waiting$', views.waiting),
    re_path(rf'^visit/{ID.format("booking_id")}$', views.visit),
    path('host', views.host),
    re_path(rf'^host/session/{ID.format("session_id")}$', views.host_session),

    # Kit API
    path('api/kit/health', api.health),
    path('api/kit/config', api.config),
    path('api/kit/slots', api.slots),
    path('api/kit/sessions', api.sessions),
    path('api/kit/bookings', api.bookings),
    re_path(rf'^api/kit/bookings/{ID.format("booking_id")}$', api.booking),
    re_path(rf'^api/kit/bookings/{ID.format("booking_id")}/checkin$', api.checkin),
    re_path(rf'^api/kit/bookings/{ID.format("booking_id")}/join$', api.join),
    re_path(rf'^api/kit/bookings/{ID.format("booking_id")}/pay$', api.pay_booking),
    path('api/kit/products', api.products),
    path('api/kit/orders', api.orders),
    re_path(rf'^api/kit/orders/{ID.format("order_id")}$', api.order),

    path('api/kit/host/login', api.host_login),
    path('api/kit/host/logout', api.host_logout),
    path('api/kit/host/overview', api.host_overview),
    path('api/kit/host/sessions', api.host_sessions),
    re_path(rf'^api/kit/host/bookings/{ID.format("booking_id")}/admit$', api.host_admit),
    re_path(rf'^api/kit/host/sessions/{ID.format("session_id")}/join$', api.host_join),
    re_path(rf'^api/kit/host/sessions/{ID.format("session_id")}/observe$', api.host_observe),
    path('api/kit/host/contacts', api.host_contacts),
    path('api/kit/host/recordings', api.host_recordings),
    path('api/kit/host/webhook-test', api.host_webhook_test),
    path('api/kit/host/conference', api.host_conference),
    path('api/kit/host/conference/reset', api.host_conference_reset),
    re_path(r'^api/kit/host/(?P<rest>.*)$', api.host_not_found),
    re_path(r'^api/kit(?:/(?P<rest>.*))?$', api.not_found),

    # Webhooks: Meet Hour (X-Signature) and Stripe (Stripe-Signature)
    path('api/webhooks/meethour', api.meethour_webhook),
    path('api/webhooks/stripe', api.stripe_webhook),
    re_path(r'^api/(?P<rest>.*)$', api.not_found),

    # Everything else: the themed 404 page
    re_path(r'^(?P<rest>.*)$', views.not_found),
]
