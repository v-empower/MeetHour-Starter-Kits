"""The kit's pages, the kit API (/api/kit/*) and the Meet Hour webhook receiver: see starterkit/kit/urls.py."""
from django.urls import include, path

urlpatterns = [
    path('', include('starterkit.kit.urls')),
]

handler404 = 'starterkit.kit.views.not_found'
