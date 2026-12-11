from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

MAX_SIMULATION_DAYS = 30


class SimulateJobRequest(BaseModel):
    """A simulation covers whole days: every day in the range, hour by hour.

    Without dates it covers today only. Each day uses the weekday or weekend
    consumption profile that fits its date, unless day_type forces one.
    """

    city_id: int
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    day_type: Optional[Literal["weekday", "weekend"]] = None
    # Upper bound of component age in years; ages are sampled below it.
    age: int = Field(10, ge=1, le=120)
    # Extra anomalies placed at random over the whole range.
    random_anomalies: int = Field(0, ge=0, le=1000)

    @model_validator(mode="after")
    def _resolve_dates(self) -> "SimulateJobRequest":
        if self.start_date is None:
            if self.end_date is not None:
                raise ValueError("end_date needs a start_date")
            self.start_date = datetime.now(tz=timezone.utc).date()
        if self.end_date is None:
            self.end_date = self.start_date
        if self.end_date < self.start_date:
            raise ValueError("end_date is before start_date")
        if (self.end_date - self.start_date).days + 1 > MAX_SIMULATION_DAYS:
            raise ValueError(f"a simulation covers at most {MAX_SIMULATION_DAYS} days")
        return self

    def days(self) -> list[date]:
        return [self.start_date + timedelta(days=i) for i in range((self.end_date - self.start_date).days + 1)]

    def params(self) -> dict[str, Any]:
        """The resolved request, as stored on the job."""
        return {
            "start_date": self.start_date.isoformat(),
            "end_date": self.end_date.isoformat(),
            "day_type": self.day_type,
            "age": self.age,
            "random_anomalies": self.random_anomalies,
        }


# The generator's styles (procedural_city_generator: CITY_TEMPLATES).
CityTemplate = Literal["default", "metropolis", "historic", "mountain"]

# Side of the generated area in metres. Below the minimum the generator has
# no room for a road network; above the maximum the densest style takes
# minutes to generate and a day of it minutes to simulate.
MIN_CITY_SIZE = 500
MAX_CITY_SIZE = 3000


class GenerateJobRequest(BaseModel):
    """A city is generated procedurally from a style, a size and a seed.

    The same three values always give the same city. Without a seed the
    generator picks one, and the city remembers it.
    """

    name: str = Field(min_length=1, max_length=100)
    template: CityTemplate = "default"
    # The city keeps its seed in a 32-bit signed column.
    seed: Optional[int] = Field(None, ge=0, le=2**31 - 1)
    width: int = Field(1000, ge=MIN_CITY_SIZE, le=MAX_CITY_SIZE)
    height: int = Field(1000, ge=MIN_CITY_SIZE, le=MAX_CITY_SIZE)

    @field_validator("name")
    @classmethod
    def _trimmed(cls, name: str) -> str:
        name = name.strip()
        if not name:
            raise ValueError("a city needs a name")
        return name

    def params(self) -> dict[str, Any]:
        """What was asked for, as stored on the job. The name is there so that a
        city being generated can be shown by its name before it exists."""
        return {"name": self.name, "template": self.template, "seed": self.seed, "width": self.width, "height": self.height}


class JobResponse(BaseModel):
    job_id: str
    status: str
    type: str
    city_id: Optional[int]
    created_at: datetime
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    params: dict[str, Any] = {}
    # How far a simulation has got: hours computed of all the hours of its
    # days. Both are empty for a generation, which has no such steps.
    hours_done: Optional[int] = None
    hours_total: Optional[int] = None

    class Config:
        from_attributes = True


# --- GET /jobs/{id}/summary ---------------------------------------------------


class WearBands(BaseModel):
    """Wear is a percentage; above these it counts as warning and as critical."""

    warning_above: float
    critical_above: float


class NetworkSize(BaseModel):
    junctions: int
    pipes: int
    sinks: int
    buildings: int
    pipe_length_km: float
    # junctions that no pipe connects to the water source; they have no
    # pressure and are left out of the pressure figures
    junctions_without_supply: int


class RunTotals(BaseModel):
    simulated_hours: int
    water_delivered_m3: float
    mean_pressure_bar: Optional[float]
    min_pressure_bar: Optional[float]
    peak_consumption_kg_per_s: Optional[float]
    peak_consumption_time: Optional[datetime]


class Condition(BaseModel):
    """One kind of component at the last simulated hour."""

    total: int
    healthy: int
    warning: int
    critical: int
    anomalous: int
    mean_wear: Optional[float]
    max_wear: Optional[float]


class NetworkCondition(BaseModel):
    junctions: Condition
    pipes: Condition
    sinks: Condition


class HourSummary(BaseModel):
    time: datetime
    mean_pressure_bar: Optional[float]
    min_pressure_bar: Optional[float]
    consumption_kg_per_s: float
    # an anomaly stays on its component, so this only grows during a run
    anomalous_components: int


ComponentKind = Literal["junction", "pipe", "sink"]


class Anomaly(BaseModel):
    kind: ComponentKind
    id: int
    # the hour the component became anomalous
    time: datetime
    wear: Optional[float]
    age: Optional[float]


class Anomalies(BaseModel):
    total: int
    junctions: int
    pipes: int
    sinks: int
    # in order of time; a long run lists the first ones only, `total` counts all
    listed: list[Anomaly]


class WornComponent(BaseModel):
    kind: ComponentKind
    id: int
    wear: float
    age: Optional[float]
    anomalous: bool


class RunSummary(BaseModel):
    job_id: str
    city_id: int
    params: dict[str, Any]
    started_at: Optional[datetime]
    completed_at: Optional[datetime]
    wear_bands: WearBands
    network: NetworkSize
    totals: RunTotals
    condition: NetworkCondition
    hours: list[HourSummary]
    anomalies: Anomalies
    most_worn: list[WornComponent]
