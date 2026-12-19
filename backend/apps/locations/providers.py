"""Place-search / geocoding provider abstraction.

No provider is configured by default, so TripWise needs no Google Maps (or any
other) credentials. Members enter places and coordinates themselves. A real
provider can be added by subclassing ``PlacesProvider`` and selecting it with
``PLACES_PROVIDER``; results it returns are stored with ``data_source=EXTERNAL``
so they are distinguishable from member-entered data.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass

from django.conf import settings


@dataclass
class PlaceResult:
    external_id: str
    name: str
    address: str
    latitude: float | None
    longitude: float | None
    category: str
    provider: str

    def as_dict(self):
        return asdict(self)


class PlacesProvider(ABC):
    name = "abstract"
    enabled = True

    @abstractmethod
    def search(self, query: str, *, near: tuple[float, float] | None = None, limit: int = 10) -> list[PlaceResult]: ...


class NullPlacesProvider(PlacesProvider):
    """Default: no external lookups. Never fabricates results."""

    name = "none"
    enabled = False

    def search(self, query, *, near=None, limit=10):
        return []


_PROVIDERS: dict[str, type[PlacesProvider]] = {"none": NullPlacesProvider}


def register(key: str, cls: type[PlacesProvider]) -> None:
    _PROVIDERS[key] = cls


def get_places_provider() -> PlacesProvider:
    key = getattr(settings, "PLACES_PROVIDER", "none")
    return _PROVIDERS.get(key, NullPlacesProvider)()
