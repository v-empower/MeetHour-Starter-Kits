from django.apps import AppConfig


class KitConfig(AppConfig):
    """The starter kit: pages, kit API, webhook receiver and their data (sessions, bookings, webhook events, settings)."""

    name = 'starterkit.kit'
    label = 'kit'
    verbose_name = 'Meet Hour starter kit'
