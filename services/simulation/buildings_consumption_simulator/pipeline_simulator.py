import numpy as np
import pandapipes as pp
import datetime
import random

from sqlalchemy import func

import pandas as pd

class PipelineSimulator:
    """Class for simulating water pipeline networks"""
    
    def __init__(self, city_id, roads, buildings, day_type="weekday", junctions=None, pipes=None, sinks=None, static_data=None, age=10, db_session=None):
        """
        Initialize the PipelineSimulator with roads and buildings

        Args:
            roads (list): List of road dictionaries with 'start' and 'end' coordinates
            buildings (list): List of building dictionaries with 'center' and 'connection' coordinates
            day_type (str): Type of day for consumption profiles ('weekday' or 'weekend')
            db_session: SQLAlchemy session for persisting network elements
        """
        self.city_id = city_id
        self.roads = roads
        self.buildings = buildings
        self.day_type = day_type
        self.junctions_dict = {}
        self.pipes_dict = {}
        self.net = pp.create_empty_network(fluid="water")
        self.sink_data = sinks if sinks is not None else []
        self.junction_data = junctions if junctions is not None else []
        self.pipe_data = pipes if pipes is not None else []
        self.db_session = db_session

        # Maps from formatted string IDs to PostgreSQL integer PKs
        self.junction_pg_id_map: dict = {}
        self.pipe_pg_id_map: dict = {}
        self.sink_pg_id_map: dict = {}

        self.next_junction_id = self._get_next_id("junction")
        self.next_pipe_id = self._get_next_id("pipe")
        self.next_sink_id = self._get_next_id("sink")

        self.prev_hour_state = None
        self.age = age
        self.components_age = {}
        
        # Define building types with consumption profiles
        self.building_profiles = None
        self.building_profiles_by_day_type = None
        self.building_types = {
            "residential": {"area_range": (80, 200), "consumption_range": (5, 8), 
                                    "curve_weekday": [0.01, 0.01, 0.01, 0.01, 0.02, 0.03, 0.08, 0.12, 0.08, 0.07, 0.04, 0.02, 0.02, 0.02, 0.03, 0.05, 0.07, 0.08, 0.10, 0.06, 0.03, 0.02, 0.01, 0.01],
                                    "curve_weekend": [0.01, 0.01, 0.01, 0.01, 0.02, 0.02, 0.06, 0.10, 0.12, 0.10, 0.06, 0.04, 0.03, 0.02, 0.02, 0.03, 0.05, 0.06, 0.09, 0.07, 0.03, 0.02, 0.01, 0.01]},
            "apartment_building": {"area_range": (600, 6000), "consumption_range": (5, 8),
                                    "curve_weekday": [0.01, 0.01, 0.01, 0.02, 0.06, 0.08, 0.12, 0.08, 0.07, 0.04, 0.02, 0.01, 0.01, 0.02, 0.04, 0.06, 0.08, 0.10, 0.07, 0.04, 0.02, 0.01, 0.01, 0.01],
                                    "curve_weekend": [0.01, 0.01, 0.01, 0.01, 0.02, 0.05, 0.08, 0.11, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02, 0.03, 0.04, 0.06, 0.07, 0.08, 0.06, 0.04, 0.02, 0.01, 0.01]},
            "industrial_building": {"area_range": (300, 1000), "consumption_range": (15, 30),
                                    "curve_weekday": [0.04, 0.03, 0.03, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.05, 0.05, 0.05, 0.06, 0.05, 0.05, 0.05, 0.04, 0.04, 0.04, 0.04, 0.04, 0.03, 0.03, 0.04],
                                    "curve_weekend": [0.05, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.05, 0.05, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.05]},
            "commercial_building": {"area_range": (100, 700), "consumption_range": (10, 25),
                                    "curve_weekday": [0.01, 0.01, 0.01, 0.02, 0.03, 0.03, 0.04, 0.03, 0.03, 0.02, 0.02, 0.02, 0.12, 0.10, 0.08, 0.08, 0.06, 0.05, 0.06, 0.08, 0.05, 0.03, 0.01, 0.01],
                                    "curve_weekend": [0.01, 0.01, 0.01, 0.01, 0.02, 0.02, 0.04, 0.06, 0.08, 0.12, 0.07, 0.05, 0.05, 0.04, 0.05, 0.06, 0.10, 0.07, 0.05, 0.03, 0.02, 0.01, 0.01, 0.01]},
            "public_institution": {"area_range": (70, 500), "consumption_range": (15, 40),
                                    "curve_weekday": [0.01, 0.01, 0.01, 0.01, 0.02, 0.03, 0.05, 0.06, 0.08, 0.07, 0.06, 0.06, 0.06, 0.07, 0.06, 0.08, 0.12, 0.07, 0.02, 0.01, 0.01, 0.01, 0.01, 0.01],
                                    "curve_weekend": [0.01, 0.01, 0.01, 0.01, 0.02, 0.04, 0.07, 0.12, 0.08, 0.06, 0.04, 0.03, 0.04, 0.07, 0.05, 0.07, 0.12, 0.06, 0.03, 0.02, 0.01, 0.01, 0.01, 0.01]}
            }

    def typical_area(self, building_type: str) -> float:
        """A floor area in m² from the range of the building's type. A type
        this simulator has no profile for counts as residential, as it does
        everywhere else here."""
        type_data = self.building_types.get(building_type) or self.building_types["residential"]
        return float(np.random.uniform(*type_data["area_range"]))

    def _get_next_id(self, component_type: str) -> int:
        """Return the next available integer ID for a component type in this city."""
        if not self.db_session:
            return 1
        # Import here to avoid circular imports at module load time
        from models import Junction, Pipe, Sink
        table_map = {"junction": Junction, "pipe": Pipe, "sink": Sink}
        model = table_map[component_type]
        max_id = (
            self.db_session.query(func.max(model.id))
            .filter(model.city_id == self.city_id)
            .scalar()
        )
        return (max_id or 0) + 1

    def create_junctions_and_pipes(self):
        """Create junctions and pipes in the network based on roads"""
        from models import Junction, Pipe

        # ---- Pass 1: pandapipes junctions + ORM Junction objects ----
        junction_id_objs = []  # list of (formatted_id, Junction ORM obj)

        for road in self.roads:
            start = tuple(map(float, road["start"]))
            end = tuple(map(float, road["end"]))
            start_height = float(road.get("start_height", 50))
            end_height = float(road["end_height"])

            if start not in self.junctions_dict:
                formatted_id = f"JUN-{self.next_junction_id:06d}"
                self.next_junction_id += 1
                self.junctions_dict[start] = pp.create_junction(
                    self.net, pn_bar=6, tfluid_k=283.15,
                    name=formatted_id, height_m=start_height, geodata=start
                )
                beta_sample = np.random.beta(5, 2)
                self.components_age[formatted_id] = int(0.5 * self.age + beta_sample * (self.age - 0.5 * self.age))
                orm_obj = Junction(
                    city_id=self.city_id,
                    coordinate_x=start[0],
                    coordinate_y=start[1],
                    height_m=start_height,
                    is_source=False,
                    p_bar_max=6.0,
                )
                junction_id_objs.append((formatted_id, orm_obj))

            if end not in self.junctions_dict:
                formatted_id = f"JUN-{self.next_junction_id:06d}"
                self.next_junction_id += 1
                self.junctions_dict[end] = pp.create_junction(
                    self.net, pn_bar=6, tfluid_k=283.15,
                    name=formatted_id, height_m=end_height, geodata=end
                )
                beta_sample = np.random.beta(5, 2)
                self.components_age[formatted_id] = int(0.5 * self.age + beta_sample * (self.age - 0.5 * self.age))
                orm_obj = Junction(
                    city_id=self.city_id,
                    coordinate_x=end[0],
                    coordinate_y=end[1],
                    height_m=end_height,
                    is_source=False,
                    p_bar_max=6.0,
                )
                junction_id_objs.append((formatted_id, orm_obj))

        # Flush junctions to get real auto-increment PKs before creating pipes
        if self.db_session:
            self.db_session.add_all(obj for _, obj in junction_id_objs)
            self.db_session.flush()
            for formatted_id, orm_obj in junction_id_objs:
                self.junction_pg_id_map[formatted_id] = orm_obj.id

        # ---- Pass 2: pandapipes pipes + ORM Pipe objects ----
        pipe_id_objs = []  # list of (formatted_id, Pipe ORM obj)

        for road in self.roads:
            start = tuple(map(float, road["start"]))
            end = tuple(map(float, road["end"]))

            formatted_id = f"PIP-{self.next_pipe_id:06d}"
            self.next_pipe_id += 1
            length_km = float(max(np.linalg.norm(np.array(start) - np.array(end)) / 1000, 1e-12))
            pp.create_pipe(
                self.net, self.junctions_dict[start], self.junctions_dict[end],
                std_type="110_PE_100_SDR_11", length_km=length_km,
                k_mm=0.0015, name=formatted_id
            )
            beta_sample = np.random.beta(2, 5)
            self.components_age[formatted_id] = int(0.5 * self.age + beta_sample * (self.age - 0.5 * self.age))

            from_name = self.net.junction.at[self.junctions_dict[start], "name"]
            to_name = self.net.junction.at[self.junctions_dict[end], "name"]
            orm_obj = Pipe(
                city_id=self.city_id,
                from_junction=self.junction_pg_id_map.get(from_name),
                to_junction=self.junction_pg_id_map.get(to_name),
                diameter_m=0.11,
                length_km=length_km,
                material="PE_100",
            )
            pipe_id_objs.append((formatted_id, orm_obj))

        if self.db_session:
            self.db_session.add_all(obj for _, obj in pipe_id_objs)
            self.db_session.flush()
            for formatted_id, orm_obj in pipe_id_objs:
                self.pipe_pg_id_map[formatted_id] = orm_obj.id
    
    def add_external_grid(self):
        """Add an external grid (water source) to the network at the junction with the highest height"""
        highest_junction = max(self.junctions_dict.items(), key=lambda item: self.net.junction.at[item[1], "height_m"])[1]
        pp.create_ext_grid(self.net, junction=highest_junction, p_bar=6, t_k=283.15, name="External Grid")

        # Record which stored junction is the source, so clients can show it
        if self.db_session:
            from models import Junction

            source_pg_id = self.junction_pg_id_map.get(self.net.junction.at[highest_junction, "name"])
            if source_pg_id is not None:
                self.db_session.query(Junction).filter(Junction.id == source_pg_id).update({"is_source": True})
    
    def create_building_sinks(self):
        """Create sinks for buildings and set up consumption profiles"""
        from models import Junction, Sink

        sink_indexes = {}
        # One consumption profile per day type, so a run can span weekdays and weekends
        profiles_by_day_type = {"weekday": {}, "weekend": {}}
        sink_orm_objects = []

        for building in self.buildings:
            if "connection" not in building:
                continue  # Skip buildings without connections

            connection_point = tuple(map(float, building["connection"]))
            building_type = building.get("building_type", "residential")
            if building_type not in self.building_types:
                building_type = "residential"  # Default to residential if type not found

            type_data = self.building_types[building_type]

            # Daily consumption follows from the floor area. A building knows
            # its area since generation, and an owner can change it; a city
            # generated before that was stored gets one drawn for the run.
            area = building.get("area") or np.random.uniform(*type_data["area_range"])
            daily_consumption = np.random.uniform(*type_data["consumption_range"]) * area  # Convert to liters/day

            # Create junction for the building if not already created
            if connection_point not in self.junctions_dict:
                formatted_id = f"JUN-{self.next_junction_id:06d}"
                self.next_junction_id += 1
                junc_pp_idx = pp.create_junction(
                    self.net, pn_bar=10, tfluid_k=283.15,
                    name=formatted_id, height_m=50
                )
                self.junctions_dict[connection_point] = junc_pp_idx

                # Connect to the nearest existing junction via a short pipe so
                # the node is reachable from the external grid (avoids PipeflowNotConverged).
                existing = [(c, idx) for c, idx in self.junctions_dict.items() if c != connection_point]
                if existing:
                    nearest_coord, nearest_idx = min(
                        existing,
                        key=lambda ci: (ci[0][0] - connection_point[0]) ** 2 + (ci[0][1] - connection_point[1]) ** 2,
                    )
                    conn_len = float(max(
                        np.linalg.norm(np.array(nearest_coord) - np.array(connection_point)) / 1000,
                        1e-6,
                    ))
                    pp.create_pipe(
                        self.net, nearest_idx, junc_pp_idx,
                        std_type="110_PE_100_SDR_11", length_km=conn_len,
                        k_mm=0.0015, name=f"PIP-{self.next_pipe_id:06d}",
                    )
                    self.next_pipe_id += 1

                if self.db_session:
                    conn_junc = Junction(
                        city_id=self.city_id,
                        coordinate_x=connection_point[0],
                        coordinate_y=connection_point[1],
                        height_m=50.0,
                        is_source=False,
                        p_bar_max=10.0,
                    )
                    self.db_session.add(conn_junc)
                    self.db_session.flush()
                    self.junction_pg_id_map[formatted_id] = conn_junc.id

            # Create sink with ID
            formatted_id = f"SNK-{self.next_sink_id:06d}"
            self.next_sink_id += 1
            sink_id = pp.create_sink(
                self.net, self.junctions_dict[connection_point], mdot_kg_per_s=0,
                name=formatted_id
            )

            # Generate age using beta distribution
            beta_sample = np.random.beta(5, 2)
            age = int(0.5 * self.age + beta_sample * (self.age - 0.5 * self.age))
            self.components_age[formatted_id] = age

            junction_pg_id = self.junction_pg_id_map.get(
                self.net.junction.at[self.junctions_dict[connection_point], "name"]
            )
            sink_orm = Sink(
                city_id=self.city_id,
                junction_id=junction_pg_id,
                building_id=building.get("db_id"),
            )
            sink_orm_objects.append((formatted_id, sink_orm))

            sink_indexes[self.junctions_dict[connection_point]] = sink_id
            for day_type, profiles in profiles_by_day_type.items():
                # Convert to hourly consumption
                profiles[sink_id] = [c * daily_consumption for c in type_data[f"curve_{day_type}"]]

        self.building_profiles_by_day_type = profiles_by_day_type
        self.building_profiles = profiles_by_day_type[self.day_type]
        building_profiles = self.building_profiles

        if self.db_session and sink_orm_objects:
            self.db_session.add_all(obj for _, obj in sink_orm_objects)
            self.db_session.flush()
            for formatted_id, orm_obj in sink_orm_objects:
                self.sink_pg_id_map[formatted_id] = orm_obj.id

        return sink_indexes, building_profiles
    
    def set_day_type(self, day_type):
        """Switch the consumption profiles for the following simulate() calls.

        The network, the component ages and the accumulated wear stay as they
        are, so consecutive days continue from each other.
        """
        self.day_type = day_type
        if self.building_profiles_by_day_type is not None:
            self.building_profiles = self.building_profiles_by_day_type[day_type]

    def inject_random_anomalies(self, count):
        """Flag up to `count` randomly chosen, still healthy components of the
        current hour as anomalous, independent of their wear."""
        healthy = [
            component
            for components in (self.junction_data, self.pipe_data, self.sink_data)
            for component in components
            if not component.get("anomaly")
        ]
        for component in random.sample(healthy, min(count, len(healthy))):
            component["anomaly"] = 1

    def simulate_consumption(self, sink_indexes, building_profiles, hour=None):
        """
        Simulate water consumption for a specific hour
        
        Args:
            sink_indexes (dict): Dictionary mapping junctions to sink IDs
            building_profiles (dict): Dictionary mapping sink IDs to hourly consumption profiles
            hour (int, optional): Hour to simulate (0-23). If None, uses current hour.
            
        Returns:
            list: Sink data with consumption values
        """
        # Beta-distribution parameters (alpha > beta -> values will be closer to the maximum)
        alpha, beta = 5, 2

        # Use current hour if not specified
        if hour is None:
            hour = datetime.datetime.now().hour
            
        sink_data = []
        for sink_id, hourly_curve in building_profiles.items():    
            max_hourly_consumption = hourly_curve[hour]
            beta_sample = np.random.beta(alpha, beta)
            randomized_consumption = beta_sample * max_hourly_consumption
            formatted_id = self.net.sink.at[sink_id, "name"]
            
            age = self.components_age.get(formatted_id, None)
            
            self.net.sink.at[sink_id, "mdot_kg_per_s"] = randomized_consumption / (3600 * 24)  # Convert to kg/s
            
            if self.prev_hour_state:
                anomaly = next((s["anomaly"] for s in self.prev_hour_state["sinks"] if s["id"] == formatted_id), 0)
            else:
                anomaly = 0
            
            sink1 = {
                "id": formatted_id,
                "time_hour": hour,
                "max_hourly_consumption": max_hourly_consumption,
                "mdot_kg_per_s": float(randomized_consumption / 3600),
                "age": age,
            }
            
            wear_result = self.calculate_sink_wear(sink=sink1)
            
            sink2 = {
                "id": formatted_id,
                "time_hour": hour,
                "max_hourly_consumption": max_hourly_consumption,
                "mdot_kg_per_s": float(randomized_consumption / 3600),
                "age": age,
                "wear": wear_result["cumulative_wear"],
                "age_factor": wear_result["age_factor"],
                "intensity_factor": wear_result["intensity_factor"],
                "consumption_factor": wear_result["consumption_factor"],
                "hourly_flow": wear_result["hourly_flow"],
                "previous_wear": wear_result["previous_wear"],
                "age_wear_threshold": wear_result["age_wear_threshold"],
                "anomaly": anomaly
            }
            sink_data.append(sink2)
            
        return sink_data
    
    def run_simulation(self, hour):
        """Run the pipeline flow simulation"""
        
        print(f"Simulating hour: {hour}")
        # print("Junctions:")
        # if self.pipe_data: 
        #     print(self.pipe_data)
        # print("Pipes:")
        # print(self.net.pipe)
        # print("Sinks:")
        # print(self.net.sink)
        # print("External Grids:")
        # print(self.net.ext_grid)
        
        #print(self.net.sink)
        
        # Hydraulics only: a water network needs pressures and flows, not
        # temperatures. The 'sequential' mode also solves heat transfer, and
        # that step hit a singular matrix on some networks and failed the
        # whole run (one test city failed every time).
        #
        # alpha=0.5 damps the Newton steps. With full steps the solver
        # oscillated at peak demand on some networks and gave up; measured on
        # such a city, 8 of 30 runs failed undamped and 0 of 30 damped.
        pp.pipeflow(self.net, mode='hydraulics', max_iter_hyd=100, alpha=0.5)
        
        #print(self.net.res_junction)
        #print(self.net.res_pipe)
    
    def collect_results(self, hour=None):
        """
        Collect simulation results for junctions and pipes
        
        Returns:
            tuple: (junction_data, pipe_data)
        """
        if hour is None:
            hour = datetime.datetime.now().hour

        # Collect junction data
        junction_data = []
        junction_index_to_coord = {int(idx): coord for coord, idx in self.junctions_dict.items()}

        external_grid_junctions = set(self.net.ext_grid["junction"].values)

        for idx, row in self.net.res_junction.iterrows():
            formatted_id = self.net.junction.at[idx, "name"]

            coord = junction_index_to_coord.get(int(idx), [0, 0])
            p_bar = float(row["p_bar"]) if not pd.isna(row["p_bar"]) else 0.0
            height = float(self.net.junction.at[idx, "height_m"]) if "height_m" in self.net.junction else 50.0
            p_bar_max = self.net.junction.at[idx, "pn_bar"]
            
            is_source = idx in external_grid_junctions
            
            age = self.components_age.get(formatted_id, None)
            
            if self.prev_hour_state:
                anomaly = next((j["anomaly"] for j in self.prev_hour_state["junctions"] if j["id"] == formatted_id), 0)
            else:
                anomaly = 0

            junction1 = {
                "id": formatted_id,
                "time_hour": hour,
                "p_bar_max": p_bar_max,
                "pn_bar": p_bar,
                "height_m": height,
                "coordinates": list(coord),
                "is_source": is_source,
                "age": age
            }
            
            wear_result = self.calculate_junction_wear(junction=junction1)
            
            junction2 = {
                "id": formatted_id,
                "time_hour": hour,
                "p_bar_max": p_bar_max,
                "pn_bar": p_bar,
                "height_m": height,
                "coordinates": list(coord),
                "is_source": is_source,
                "age": age,
                "wear": wear_result["cumulative_wear"],
                "age_factor": wear_result["age_factor"],
                "pressure_factor": wear_result["pressure_factor"],
                "pressure_drop": wear_result["pressure_drop"],
                "previous_wear": wear_result["previous_wear"],
                "age_wear_threshold": wear_result["age_wear_threshold"],
                "anomaly": anomaly
            }
            junction_data.append(junction2)

        # Collect pipe data
        pipe_data = []
        for i, row in self.net.res_pipe.iterrows():
            formatted_id = self.net.pipe.at[i, "name"]

            from_junction_coord = junction_index_to_coord.get(int(self.net.pipe.at[i, "from_junction"]))
            to_junction_coord = junction_index_to_coord.get(int(self.net.pipe.at[i, "to_junction"]))

            from_junction_id = next(
                (j["id"] for j in junction_data if j["coordinates"] == list(from_junction_coord)), None
            )
            to_junction_id = next(
                (j["id"] for j in junction_data if j["coordinates"] == list(to_junction_coord)), None
            )

            if from_junction_id is None or to_junction_id is None:
                raise ValueError(f"Could not find junction IDs for pipe: {from_junction_coord} -> {to_junction_coord}")

            age = self.components_age.get(formatted_id, None)

            if self.prev_hour_state:
                anomaly = next((p["anomaly"] for p in self.prev_hour_state["pipes"] if p["id"] == formatted_id), 0)
            else:
                anomaly = 0

            pipe1 = {
                "id": formatted_id,
                "time_hour": hour,
                "from_junction": from_junction_id,
                "to_junction": to_junction_id,
                "v_mean_m_per_s": float(row["v_mean_m_per_s"]) if not pd.isna(row["v_mean_m_per_s"]) else 0.0,
                "p_from_bar": float(row["p_from_bar"]) if not pd.isna(row["p_from_bar"]) else 0.0,
                "p_to_bar": float(row["p_to_bar"]) if not pd.isna(row["p_to_bar"]) else 0.0,
                "mdot_from_kg_per_s": float(row["mdot_from_kg_per_s"]) if not pd.isna(row["mdot_from_kg_per_s"]) else 0.0,
                "mdot_to_kg_per_s": float(row["mdot_to_kg_per_s"]) if not pd.isna(row["mdot_to_kg_per_s"]) else 0.0,
                "vdot_m3_per_s": float(row["vdot_m3_per_s"]) if not pd.isna(row["vdot_m3_per_s"]) else 0.0,
                "reynolds": float(row["reynolds"]) if not pd.isna(row["reynolds"]) else 0.0,
                "age": age
            }
            
            wear_result = self.calculate_pipe_wear(pipe=pipe1)
            
            pipe2 = {
                "id": formatted_id,
                "time_hour": hour,
                "from_junction": from_junction_id,
                "to_junction": to_junction_id,
                "v_mean_m_per_s": float(row["v_mean_m_per_s"]) if not pd.isna(row["v_mean_m_per_s"]) else 0.0,
                "p_from_bar": float(row["p_from_bar"]) if not pd.isna(row["p_from_bar"]) else 0.0,
                "p_to_bar": float(row["p_to_bar"]) if not pd.isna(row["p_to_bar"]) else 0.0,
                "mdot_from_kg_per_s": float(row["mdot_from_kg_per_s"]) if not pd.isna(row["mdot_from_kg_per_s"]) else 0.0,
                "mdot_to_kg_per_s": float(row["mdot_to_kg_per_s"]) if not pd.isna(row["mdot_to_kg_per_s"]) else 0.0,
                "vdot_m3_per_s": float(row["vdot_m3_per_s"]) if not pd.isna(row["vdot_m3_per_s"]) else 0.0,
                "reynolds": float(row["reynolds"]) if not pd.isna(row["reynolds"]) else 0.0,
                "age": age,
                "wear": wear_result["cumulative_wear"],
                "age_factor": wear_result["age_factor"],
                "turbulence_factor": wear_result["turbulence_factor"],
                "intensity_factor": wear_result["intensity_factor"],
                "previous_wear": wear_result["previous_wear"],
                "age_wear_threshold": wear_result["age_wear_threshold"],
                "base_k_mm": wear_result["base_k_mm"],
                "max_k_mm": wear_result["max_k_mm"],
                "new_k_mm": wear_result["new_k_mm"],
                "anomaly": anomaly
            }
            pipe_data.append(pipe2)

        return junction_data, pipe_data
    
    def calculate_pipe_wear(self, pipe, max_lifetime=20, age_ratio=0.5, turbulence_ratio=0.3, intensity_ratio=0.2):
        """
        Calculate the wear of a pipe based on age, turbulence, and usage intensity.
        
        Args:
            pipe: The pipe.
            max_lifetime (int): Maximum lifetime of the pipe in years.
            age_ratio (float): Weight of the age factor (default 0.5).
            turbulence_ratio (float): Weight of the turbulence factor (default 0.3).
            intensity_ratio (float): Weight of the usage intensity factor (default 0.2).
        
        Returns:
            float: The calculated wear percentage (0–100%).
        """
        prev_pipes = self.prev_hour_state["pipes"] if self.prev_hour_state else []
        prev_pipe = next((p for p in prev_pipes if p["id"] == pipe["id"]), None)
        
        # Get the pipe's age
        pipe_age = pipe["age"] if pipe["age"] is not None else 0
        age_factor = min(pipe_age / max_lifetime, 1) if max_lifetime > 0 else 0  # Normalize age to a 0–1 range

        # Get the pipe's Reynolds number (turbulence)
        turbulence_factor = 0
        new_k_mm = None
        base_k_mm = None
        max_k_mm = None
        if prev_pipe:
            if prev_pipe["reynolds"] > 4000:
                # Calculate turbulence factor
                turbulence = (prev_pipe["reynolds"] - 4000) / 4000 * 0.1 # Normalize turbulence (4000 is the threshold for turbulence)
                turbulence_factor = min(turbulence, 1)  # Cap at 1
                
                # Update the pipe's k_mm based on turbulence
                pipe_index = self.net.pipe[self.net.pipe["name"] == pipe["id"]].index[0]
                base_k_mm = self.net.pipe.at[pipe_index, "k_mm"]
                
                # Determine the pipe's wall thickness (max_k_mm)
                pipe_std_type = self.net.pipe.at[pipe_index, "std_type"]
                if pipe_std_type == "110_PE_100_SDR_11":
                    max_k_mm = 10.0 / 1000  # Convert to meters (10 mm)
                else:
                    max_k_mm = 5.0 / 1000  # Default wall thickness (5 mm)
                
                new_k_mm = base_k_mm + turbulence * 0.2 * (max_k_mm - base_k_mm)
                
                # Update the pipe's k_mm in the network
                self.net.pipe.at[pipe_index, "k_mm"] = new_k_mm
                
        # Calculate usage intensity factor hourly
        intensity_factor = 0
        if prev_pipe:
            v_mean = prev_pipe["v_mean_m_per_s"]
            intensity_factor = min(v_mean / 1.5, 1)  # Normalize intensity (5 m/s is an arbitrary threshold)

        # Calculate the wear for the current hour
        current_wear = (turbulence_factor * turbulence_ratio) + (intensity_factor * intensity_ratio)
        current_wear_percentage = min(current_wear * 100, 100)  # Convert to percentage and cap at 100%

        # Add the previous wear to the current wear
        previous_wear = prev_pipe["wear"] if prev_pipe and "wear" in prev_pipe else 0

        # Add age factor only if previous wear is smaller than age_factor * age_ratio
        age_wear_threshold = age_factor * age_ratio * 100
        if previous_wear < age_wear_threshold:
            cumulative_wear = max(previous_wear, age_wear_threshold) + current_wear_percentage
        else:
            cumulative_wear = previous_wear + current_wear_percentage

        # Ensure wear does not decrease
        cumulative_wear = max(cumulative_wear, previous_wear)

        # Ensure wear does not exceed 100%
        cumulative_wear = min(cumulative_wear, 100)

        return {
            "cumulative_wear": cumulative_wear,
            "age_factor": age_factor,
            "turbulence_factor": turbulence_factor,
            "intensity_factor": intensity_factor,
            "current_wear_percentage": current_wear_percentage,
            "previous_wear": previous_wear,
            "age_wear_threshold": age_wear_threshold,
            "new_k_mm": new_k_mm,
            "base_k_mm": base_k_mm,
            "max_k_mm": max_k_mm,
        }
    
    def calculate_sink_wear(self, sink, max_lifetime=20, age_ratio=0.4, intensity_ratio=0.3, consumption_ratio=0.3):
        """
        Calculate the wear of a sink based on age and water usage intensity.
        
        Args:
            sink: The sink.
            max_lifetime (int): Maximum lifetime of the sink in years.
            age_ratio (float): Weight of the age factor (default 0.5).
            intensity_ratio (float): Weight of the intensity factor (default 0.5).
        
        Returns:
            float: The cumulative wear percentage (0–100%).
        """
        prev_sinks = self.prev_hour_state["sinks"] if self.prev_hour_state else []
        prev_sink = next((s for s in prev_sinks if s["id"] == sink["id"]), None)
        
        # Calculate age factor
        sink_age = sink["age"] if sink["age"] is not None else 0
        age_factor = min(sink_age / max_lifetime, 1) if max_lifetime > 0 else 0  # Normalize age to a 0–1 range

        # Calculate intensity factor
        intensity_factor = sink["mdot_kg_per_s"] / 0.1  # Normalize intensity (0.1 kg/s is an arbitrary threshold)
        intensity_factor = min(intensity_factor, 1)  # Cap at 1
        intensity_factor = 0
        
        # Calculate consumption stress factor
        consumption_factor = 0
        max_hourly_consumption = sink.get("max_hourly_consumption", 1)  # Default to 1 if not provided
        hourly_flow = sink["mdot_kg_per_s"] * 3600
        if abs(sink["mdot_kg_per_s"] * 3600 - max_hourly_consumption) < 0.15:
            print(f"Max hourly consumption: {max_hourly_consumption} and mdot_kg_per_h: {sink['mdot_kg_per_s'] * 3600} and {abs(sink['mdot_kg_per_s'] * 3600 - max_hourly_consumption)}")
            consumption_factor = sink["mdot_kg_per_s"] / (max_hourly_consumption / 3600) if max_hourly_consumption > 0 else 0  # Normalize consumption
            consumption_factor = min(consumption_factor, 1)  # Cap at 1

        # Calculate the wear for the current hour
        current_wear = (intensity_factor * intensity_ratio) + (consumption_factor * consumption_ratio)
        current_wear_percentage = min(current_wear * 100, 100)  # Convert to percentage and cap at 100%

        # Add the previous wear to the current wear
        previous_wear = prev_sink["wear"] if prev_sink and "wear" in prev_sink else 0

        # Add age factor only if previous wear is smaller than age_factor * age_ratio
        age_wear_threshold = age_factor * age_ratio * 100
        if previous_wear < age_wear_threshold:
            cumulative_wear = max(previous_wear, age_wear_threshold) + current_wear_percentage
        else:
            cumulative_wear = previous_wear + current_wear_percentage

        # Ensure wear does not decrease
        cumulative_wear = max(cumulative_wear, previous_wear)

        # Ensure wear does not exceed 100%
        cumulative_wear = min(cumulative_wear, 100)

        return {
            "cumulative_wear": cumulative_wear,
            "age_factor": age_factor,
            "intensity_factor": intensity_factor,
            "consumption_factor": consumption_factor,
            "hourly_flow": hourly_flow,
            "max_hourly_consumption": max_hourly_consumption,
            "previous_wear": previous_wear,
            "current_wear_percentage": current_wear_percentage,
            "age_wear_threshold": age_wear_threshold
        }
    
    def calculate_junction_wear(self, junction, max_lifetime=20, age_ratio=0.5, pressure_ratio=0.5):
        """
        Calculate the wear of a junction based on age and pressure drop.
        
        Args:
            junction: The junction.
            max_lifetime (int): Maximum lifetime of the junction in years.
            age_ratio (float): Weight of the age factor (default 0.5).
            pressure_ratio (float): Weight of the pressure drop factor (default 0.5).
        
        Returns:
            float: The cumulative wear percentage (0–100%).
        """
        prev_junctions = self.prev_hour_state["junctions"] if self.prev_hour_state else []
        prev_junction = next((j for j in prev_junctions if j["id"] == junction["id"]), None)
        
        # Calculate age factor
        junction_age = junction["age"] if junction["age"] is not None else 0
        age_factor = min(junction_age / max_lifetime, 1) if max_lifetime > 0 else 0  # Normalize age to a 0–1 range

        # Calculate pressure drop factor
        pressure_factor = 0
        pressure_drop = None
        if prev_junction:
            pressure_drop = abs(prev_junction["p_bar_max"] - junction["p_bar_max"])
            if pressure_drop >= prev_junction["p_bar_max"] * 0.5:  # Arbitrary threshold for pressure drop
                pressure_factor = (pressure_drop - prev_junction["p_bar_max"] * 0.5) / prev_junction["p_bar_max"] if prev_junction["p_bar_max"] > 0 else 0
                pressure_factor = min(pressure_factor, 1)  # Cap at 1

        # Calculate the wear for the current hour
        current_wear =(pressure_factor * pressure_ratio)
        current_wear_percentage = min(current_wear * 100, 100)  # Convert to percentage and cap at 100%

        # Add the previous wear to the current wear
        previous_wear = prev_junction["wear"] if prev_junction and "wear" in prev_junction else 0
        
        # Add age factor only if previous wear is smaller than age_factor * age_ratio
        age_wear_threshold = age_factor * age_ratio * 100

        if previous_wear < age_wear_threshold:
            cumulative_wear = max(previous_wear, age_wear_threshold) + current_wear_percentage
        else:
            cumulative_wear = previous_wear + current_wear_percentage
            
        # Ensure wear does not decrease
        cumulative_wear = max(cumulative_wear, previous_wear)

        # Ensure wear does not exceed 100%
        cumulative_wear = min(cumulative_wear, 100)

        return {
            "cumulative_wear": cumulative_wear,
            "age_factor": age_factor,
            "pressure_drop": pressure_drop,
            "pressure_factor": pressure_factor,
            "previous_wear": previous_wear,
            "current_wear_percentage": current_wear_percentage,
            "age_wear_threshold": age_wear_threshold
        }

    def simulate_with_sink_leak(self, hour, sink_id, leak_factor=100):
        """
        Simulate pipeline network with a leak at a specific sink
        
        Args:
            hour (int): Hour of the day (0-23)
            sink_id (int): ID of the sink/building where leak occurs
            leak_factor (float): Factor to multiply flow rate by (default 1.5)
        
        Returns:
            dict: Simulation results with leak applied
        """
        # Check if sink data already exists
        if self.sink_data:
            # Adjust the specific sink's consumption
            for sink in self.sink_data:
                if sink["sink_id"] == sink_id:
                    sink["mdot_kg_per_s"] *= leak_factor
                    self.net.sink.at[sink_id, "mdot_kg_per_s"] = sink["mdot_kg_per_s"] / 3600  # Convert to kg/s
                    break
        else:
            # Simulate consumption for all sinks
            self.create_junctions_and_pipes()
            self.add_external_grid()
            sink_indexes, building_profiles = self.create_building_sinks()
            self.sink_data = self.simulate_consumption(sink_indexes, building_profiles, hour)
            
            # Adjust the specific sink's consumption
            for sink in self.sink_data:
                if sink["sink_id"] == sink_id:
                    sink["mdot_kg_per_s"] *= leak_factor
                    self.net.sink.at[sink_id, "mdot_kg_per_s"] = sink["mdot_kg_per_s"] / 3600  # Convert to kg/s
                    break

        # Rerun the simulation with the updated sink data
        self.run_simulation(hour)
        self.junction_data, self.pipe_data = self.collect_results(hour)
        
        return {
            "junctions": self.junction_data,
            "pipes": self.pipe_data,
            "sinks": self.sink_data
        }

    def simulate_hours_with_sink_leak(self, start_hour, end_hour, sink_id, leak_factor=100):
        """
        Simulate pipeline network with a leak at a specific sink for multiple hours
        
        Args:
            start_hour (int): Starting hour of the day (0-23)
            end_hour (int): Ending hour of the day (0-23)
            sink_id (int): ID of the sink/building where leak occurs
            leak_factor (float): Factor to multiply flow rate by (default 1.5)
        
        Returns:
            dict: Dictionary of simulation results for each hour, with leak applied
        """
        results_by_hour = {}
        
        # Create junctions, pipes, and external grid once
        self.create_junctions_and_pipes()
        self.add_external_grid()
        sink_indexes, building_profiles = self.create_building_sinks()
        
        for hour in range(start_hour, end_hour + 1):
            # Reset sink data to initial state for each hour
            self.sink_data = self.simulate_consumption(sink_indexes, building_profiles, hour)
            
            # Apply leak to the specific sink
            for sink in self.sink_data:
                if sink["sink_id"] == sink_id:
                    sink["mdot_kg_per_s"] *= leak_factor
                    self.net.sink.at[sink_id, "mdot_kg_per_s"] = sink["mdot_kg_per_s"] / 3600  # Convert to kg/s
                    break
            
            # Run simulation for the current hour
            self.run_simulation(hour)
            junction_data, pipe_data = self.collect_results(hour)
            
            # Store results for the current hour
            results_by_hour[hour] = {
                "junctions": junction_data,
                "pipes": pipe_data,
                "sinks": self.sink_data
            }
        
        return results_by_hour
    
    def simulate_pipe_break(self, hour, break_junction, junction1_id, junction2_id, simulation_data):
        """
        Simulate a pipe break by inserting a junction and placing a valve on the lower pressure side.
        
        Args:
            hour (int): Hour of the simulation (0-23).
            junction1_id (int): First junction ID.
            junction2_id (int): Second junction ID.
        
        Returns:
            dict: Updated simulation data after the pipe break.
        """
        results_by_hour = {}
        self.create_junctions_and_pipes()
        self.add_external_grid()
        sink_indexes, building_profiles = self.create_building_sinks()
        
        #print(simulation_data["junctions"])
        junction1 = simulation_data["junctions"][junction1_id]
        junction2 = simulation_data["junctions"][junction2_id]
        
        bj = None
        for j in self.junctions_dict:
            if j == break_junction["coordinates"]:
                bj = j
                break
            
        if junction1 == None or junction2 == None:
            return {"error": "Junctions not found."}
        
        p1 = junction1["p_bar_max"]
        p2 = junction2["p_bar_max"]
        
        # Determine the low-pressure junction
        low_pressure_junction = junction1_id if p1 < p2 else junction2_id

        # Identify the broken pipe and its flow rate
        broken_pipe = None
        for pipe in simulation_data["pipes"]:
            if (pipe["from_junction"] == junction1_id and pipe["to_junction"] == junction2_id) or (pipe["from_junction"] == junction2_id and pipe["to_junction"] == junction1_id):
                broken_pipe = pipe
                break
        
        if broken_pipe is None:
            return {"error": "Pipe between junctions not found."}

        flow_rate = abs(broken_pipe["mdot_from_kg_per_s"])  # Get current flow rate (absolute value)

        # Create a sink at the break junction with the same consumption as the flow rate
        pp.create_sink(self.net, junction=self.junctions_dict[bj], mdot_kg_per_s=flow_rate, name="Break_Sink")
        
        # Place a valve at the lower-pressure side
        pp.create_valve(self.net, from_junction=self.junctions_dict[bj], to_junction=low_pressure_junction, diameter_m=0.11, opened=False, name="Break_Valve")
        
        for h in range(hour, 24):
            # Run simulation again
            self.sink_data = self.simulate_consumption(sink_indexes, building_profiles, h)
            self.run_simulation(h)
            junction_data, pipe_data = self.collect_results(h)

            results_by_hour[h] = {
                    "junctions": junction_data,
                    "pipes": pipe_data,
                    "sinks": self.sink_data,
            }
            
        return results_by_hour
    
    def update_network_elements(self):
        """
        Check all network elements (pipes, junctions, sinks) for wear and determine if anomalies occur based on wear percentage.
        Adjusted to ensure 1-5 anomalies occur daily in a city.

        Updates the "anomaly" attribute of elements if an anomaly is detected.

        Returns:
            dict: Dictionary containing lists of elements with detected anomalies.
        """
        anomalous_elements = {
            "pipes": [],
            "junctions": [],
            "sinks": []
        }

        # Adjusted probability scaling to achieve 1-5 anomalies daily
        daily_anomaly_target = 3  # Average target anomalies per day
        hours_in_day = 24

        # Check pipes
        if self.pipe_data:
            anomaly_probability_scale = daily_anomaly_target / (hours_in_day * len(self.pipe_data))
            for i, pipe in enumerate(self.pipe_data):
                wear = pipe.get("wear", 0)  # Get the wear percentage (default to 0 if not present)
                probability = (wear / 100) * anomaly_probability_scale  # Adjusted probability

                if random.random() <= probability:
                    self.pipe_data[i]["anomaly"] = 1  # Update anomaly attribute using index
                    anomalous_elements["pipes"].append(pipe)
                    print(f"Anomaly detected in pipe {pipe['id']} with wear {wear}%")
                    print(self.pipe_data[i])

        # Check junctions
        if self.junction_data:
            anomaly_probability_scale = daily_anomaly_target / (hours_in_day * len(self.junction_data))
            for i, junction in enumerate(self.junction_data):
                wear = junction.get("wear", 0)
                probability = (wear / 100) * anomaly_probability_scale

                if random.random() <= probability:
                    self.junction_data[i]["anomaly"] = 1  # Update anomaly attribute using index
                    anomalous_elements["junctions"].append(junction)
                    print(f"Anomaly detected in junction {junction['id']} with wear {wear}%")
                    print(self.junction_data[i])

        # Check sinks
        if self.sink_data:
            anomaly_probability_scale = daily_anomaly_target / (hours_in_day * len(self.sink_data))
            for i, sink in enumerate(self.sink_data):
                wear = sink.get("wear", 0)
                probability = (wear / 100) * anomaly_probability_scale

                if random.random() <= probability:
                    self.sink_data[i]["anomaly"] = 1  # Update anomaly attribute using index
                    anomalous_elements["sinks"].append(sink)
                    print(f"Anomaly detected in sink {sink['id']} with wear {wear}%")
                    print(self.sink_data[i])

        return anomalous_elements

    def simulate(self, hour=None, random_anomalies_by_hour=None, on_hour=None):
        """
        Run the complete simulation process
        
        Args:
            hour (int, optional): Hour to simulate (0-23). If None, simulates the whole day.
            random_anomalies_by_hour (dict, optional): hour -> number of anomalies to
                inject at that hour, on top of the wear-based ones.
            on_hour (callable, optional): called with each hour of the day once it
                has been simulated, to report how far the day has got.
            
        Returns:
            dict: Simulation results with junctions, pipes, and sinks
        """
        random_anomalies_by_hour = random_anomalies_by_hour or {}
        results_by_hour = {}
        building_profiles = self.building_profiles
        sink_indexes = None
        
        # Check if the network already has junctions, pipes, and sinks
        if self.net.junction.empty or self.net.pipe.empty:
            print("Creating junctions and pipes...")
            self.create_junctions_and_pipes()
        if self.net.ext_grid.empty:
            print("Adding external grid...")
            self.add_external_grid()
        if building_profiles is None:
            print("Creating building sinks...")
            sink_indexes, building_profiles = self.create_building_sinks()
        
        if hour is None:
            for hour in range(24):
                self.sink_data = self.simulate_consumption(sink_indexes, building_profiles, hour)
                self.run_simulation(hour)
                self.junction_data, self.pipe_data = self.collect_results(hour)
                
                anomalous_elements = self.update_network_elements()
                if anomalous_elements:
                    print(f"Anomalies detected in {sum(len(v) for v in anomalous_elements.values())} elements at hour {hour}.")
                if random_anomalies_by_hour.get(hour):
                    self.inject_random_anomalies(random_anomalies_by_hour[hour])
            
                # Save the current hour and state
                self.prev_hour_state = {
                    "junctions": self.junction_data,
                    "pipes": self.pipe_data,
                    "sinks": self.sink_data
                }
                
                # print(self.prev_hour_state)
                
                results_by_hour[hour] = {
                    "junctions": self.junction_data,
                    "pipes": self.pipe_data,
                    "sinks": self.sink_data
                }
                if on_hour is not None:
                    on_hour(hour)
        else:
            self.sink_data = self.simulate_consumption(sink_indexes, building_profiles, hour) 
            self.run_simulation(hour)
            self.junction_data, self.pipe_data = self.collect_results(hour)
        
            results_by_hour = {
                "junctions": self.junction_data,
                "pipes": self.pipe_data,
                "sinks": self.sink_data
            }
        
        return results_by_hour