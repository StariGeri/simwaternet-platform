import uuid
from datetime import datetime
from sqlalchemy import (
    Column, Integer, String, Float, Boolean, DateTime, Text,
    ForeignKey
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import declarative_base

Base = declarative_base()
TSBase = declarative_base()


# ---------------------------------------------------------------------------
# PostgreSQL (simiem) models
# ---------------------------------------------------------------------------

class City(Base):
    __tablename__ = "cities"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String, nullable=False)
    template = Column(String, default="default")
    seed = Column(Integer, nullable=True)
    width = Column(Integer, default=1000)
    height = Column(Integer, default=1000)
    owner_id = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class Road(Base):
    __tablename__ = "roads"

    id = Column(Integer, primary_key=True, autoincrement=True)
    city_id = Column(Integer, ForeignKey("cities.id"), nullable=False)
    start_x = Column(Float, nullable=False)
    start_y = Column(Float, nullable=False)
    end_x = Column(Float, nullable=False)
    end_y = Column(Float, nullable=False)
    start_height = Column(Float, default=50.0)
    end_height = Column(Float, default=50.0)
    road_type = Column(String, default="normal")
    width = Column(Float, default=1.0)


class Building(Base):
    __tablename__ = "buildings"

    id = Column(Integer, primary_key=True, autoincrement=True)
    city_id = Column(Integer, ForeignKey("cities.id"), nullable=False)
    center_x = Column(Float, nullable=False)
    center_y = Column(Float, nullable=False)
    width = Column(Float, nullable=False)
    height = Column(Float, nullable=False)
    angle = Column(Float, default=0.0)
    building_type = Column(String, default="residential")
    terrain_height = Column(Float, nullable=True)
    corners = Column(JSONB, nullable=True)
    connection_x = Column(Float, nullable=True)
    connection_y = Column(Float, nullable=True)
    # Floor area in m². The water demand of a building follows from it.
    area = Column(Float, nullable=True)


class Junction(Base):
    __tablename__ = "junctions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    city_id = Column(Integer, ForeignKey("cities.id"), nullable=False)
    coordinate_x = Column(Float, nullable=False)
    coordinate_y = Column(Float, nullable=False)
    height_m = Column(Float, default=50.0)
    is_source = Column(Boolean, default=False)
    p_bar_max = Column(Float, default=6.0)


class Pipe(Base):
    __tablename__ = "pipes"

    id = Column(Integer, primary_key=True, autoincrement=True)
    city_id = Column(Integer, ForeignKey("cities.id"), nullable=False)
    from_junction = Column(Integer, ForeignKey("junctions.id"), nullable=False)
    to_junction = Column(Integer, ForeignKey("junctions.id"), nullable=False)
    diameter_m = Column(Float, default=0.11)
    length_km = Column(Float, nullable=False)
    material = Column(String, default="PE_100")


class Sink(Base):
    __tablename__ = "sinks"

    id = Column(Integer, primary_key=True, autoincrement=True)
    city_id = Column(Integer, ForeignKey("cities.id"), nullable=False)
    junction_id = Column(Integer, ForeignKey("junctions.id"), nullable=False)
    building_id = Column(Integer, ForeignKey("buildings.id"), nullable=True)


class SimulationJob(Base):
    __tablename__ = "simulation_jobs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    city_id = Column(Integer, ForeignKey("cities.id"), nullable=True)
    type = Column(String(50), nullable=False)    # 'generate' | 'simulate'
    status = Column(String(50), default="queued", nullable=False)  # queued | started | finished | failed
    created_at = Column(DateTime, default=datetime.utcnow)
    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    result = Column(JSONB, nullable=True)
    error = Column(Text, nullable=True)
    # User who submitted the job. A generation job has no city until it
    # finishes, so this is what ties it to its requester.
    created_by = Column(Integer, nullable=True)
    # What the job was asked to do (date range, age, ...), as submitted.
    params = Column(JSONB, nullable=False, default=dict)
    # How many hours a simulation has computed so far. The worker updates it
    # while it runs, in commits of its own; a generation leaves it empty.
    hours_done = Column(Integer, nullable=True)


class CityShare(Base):
    __tablename__ = "city_shares"

    city_id = Column(Integer, ForeignKey("cities.id"), primary_key=True)
    user_id = Column(Integer, primary_key=True)


# ---------------------------------------------------------------------------
# TimescaleDB (timeseries) models
# ---------------------------------------------------------------------------
#
# Every row belongs to the simulation job that produced it. job_id is part of
# the identity: two runs on the same city produce rows with the same time and
# component id, and without job_id they would be indistinguishable.

class JunctionState(TSBase):
    __tablename__ = "junction_states"

    job_id = Column(UUID(as_uuid=True), primary_key=True)
    time = Column(DateTime, primary_key=True, default=datetime.utcnow)
    city_id = Column(Integer, nullable=False)
    junction_id = Column(Integer, primary_key=True)
    p_bar = Column(Float, nullable=True)
    wear = Column(Float, nullable=True)
    anomaly = Column(Integer, default=0)
    details = Column(JSONB, nullable=True)


class PipeState(TSBase):
    __tablename__ = "pipe_states"

    job_id = Column(UUID(as_uuid=True), primary_key=True)
    time = Column(DateTime, primary_key=True, default=datetime.utcnow)
    city_id = Column(Integer, nullable=False)
    pipe_id = Column(Integer, primary_key=True)
    v_mean_m_per_s = Column(Float, nullable=True)
    p_from_bar = Column(Float, nullable=True)
    p_to_bar = Column(Float, nullable=True)
    mdot_kg_per_s = Column(Float, nullable=True)
    wear = Column(Float, nullable=True)
    anomaly = Column(Integer, default=0)
    details = Column(JSONB, nullable=True)


class SinkState(TSBase):
    __tablename__ = "sink_states"

    job_id = Column(UUID(as_uuid=True), primary_key=True)
    time = Column(DateTime, primary_key=True, default=datetime.utcnow)
    city_id = Column(Integer, nullable=False)
    sink_id = Column(Integer, primary_key=True)
    mdot_kg_per_s = Column(Float, nullable=True)
    wear = Column(Float, nullable=True)
    anomaly = Column(Integer, default=0)
    details = Column(JSONB, nullable=True)
