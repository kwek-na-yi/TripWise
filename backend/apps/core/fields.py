from rest_framework import serializers


class RelativeImageField(serializers.ImageField):
    """Image field that always returns a site-relative URL (e.g. /media/covers/x.jpg).

    The frontend proxies /media to Django, so relative URLs work in every
    deployment without leaking internal backend hostnames.
    """

    def to_representation(self, value):
        if not value:
            return None
        try:
            return value.url
        except ValueError:
            return None
