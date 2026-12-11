import numpy as np
import heapq  # Priority queue for procedural generation
from shapely.geometry import LineString, Point, Polygon
from sklearn.cluster import KMeans
from noise import pnoise2
import math
import random  # for generating a random seed if none provided
from collections import defaultdict
from scipy.spatial.distance import pdist, squareform
from scipy.sparse.csgraph import minimum_spanning_tree

# -------------------------- CONFIGURATION --------------------------
# Base configuration used as default
BASE_CONFIG = {
    "num_highways": 4,                    # Number of main highways to generate
    "highway_min_length": 150,            # Minimum length for a highway segment (main highways)
    "highway_max_length": 350,            # Maximum length for a highway segment (main highways)
    "side_road_min_length": 100,          # Minimum length for a side road segment
    "side_road_max_length": 150,          # Maximum length for a side road segment
    "highway_branch_angle_range": (-30, 30),  # Range (in degrees) for main road extension rotation
    "side_road_branch_variation": (-5, 5),    # Variation (in degrees) added to perpendicular branches
    "branch_probability": 0.5,            # Chance that a branch (side road) is created
    "max_iterations": 200,                # Maximum iterations in the generation loop
    "intersection_snap_distance": 150,    # Snap distance for non-main roads
    "highway_snap_distance": 200,         # Snap distance for main roads

    # Terrain / Height Map parameters:
    "height_noise_scale": 1000,           # Larger scale => smoother, broader height changes
    "height_octaves": 2,                  # Number of octaves for Perlin noise
    "height_amplitude": 100,              # Overall vertical range of heights
    "min_intersection_separation": 5.0,   # Minimum distance between intersection points
}

# Templates with custom configurations for different city styles
CITY_TEMPLATES = {
    "default": {},  # Uses base config as is
    
    "metropolis": {
        "num_districts": 6,                       # 6 districts (szigetek)
        "district_size_min": 500,                 # Minimum district méret (300->500)
        "district_size_max": 1000,                # Maximum district méret (600->1000) 
        "grid_blocks_per_district_min": 5,        # Minimum 5x5 blocks (3->5)
        "grid_blocks_per_district_max": 10,       # Maximum 10x10 blocks
        "district_separation": 150,               # Még közelebb district-ek (200->150)
        "highway_connection_density": 0.8,        # Több összekötő út (új paraméter)
        "highway_width": 40,                      # Highway width
        "avenue_width": 25,                       # Avenue width
        "street_width": 15,                       # Street width
        "roundabout_probability": 0.05,           # Sokkal kevesebb körforgalom
        "roundabout_radius_min": 25,              # Nagyobb roundabout size
        "roundabout_radius_max": 45,              # Nagyobb körforgalmak
        "building_density": 2.0,                  # Sokkal több épület a nagyobb blokkokban
        "max_iterations": 10,                     # Kevesebb procedural generation
        "height_amplitude": 15,                   # Mostly flat terrain
        "central_zone_radius": 0.3,               # CBD area
        "residential_zone_radius": 0.7,           # Residential area
        "industrial_zone_start": 0.75,            # Industrial zone at edges
        "edge_connection_mode": True,             # Kapcsolódás a széleken keresztül
        "buildings_on_highways": True,            # Épületek az összekötő utakon (új)
        "island_spacing_factor": 1.5,             # Közelebb a szigetek (2.0->1.5)
        "min_island_distance": 100,               # Csökkentett minimum távolság
    },
    
    "historic": {
        "num_highways": 3,                        # Fewer main roads
        "highway_branch_angle_range": (-30, 30),  # More winding main roads
        "side_road_branch_variation": (-30, 30),  # Very winding side roads
        "branch_probability": 0.75,               # Organic growth pattern
        "min_intersection_separation": 10.0,       # Allows tight intersections
        "intersection_snap_distance": 100,         # Less regular snapping
        "height_amplitude": 120,                  # More varied terrain
    },
    
    "mountain": {
        "num_highways": 1,
        "highway_branch_angle_range": (-40, 40),  # Winding mountain roads
        "side_road_branch_variation": (-20, 20),  # Adapting to terrain
        "branch_probability": 0.6,                # Fewer branches due to terrain constraints
        "max_iterations": 150,                    # Fewer roads overall
        "height_noise_scale": 800,                # More rapid terrain changes
        "height_amplitude": 200,                  # Dramatic height differences
        "height_octaves": 3,                      # More complex terrain
    }
}

# Default config to be used (will be updated based on template)
CONFIG = BASE_CONFIG.copy()
# --------------------------------------------------------------------

class RoadSegment:
    """Represents a road segment (pipe) with a type: main, side, or building connection."""
    def __init__(self, start, end, time_delay=0, metadata=None):
        if metadata is None:
            metadata = {"pipe_type": "side"}  # Default to side road if not specified
        self.start = start
        self.end = end
        self.time_delay = time_delay
        self.metadata = metadata

    def length(self):
        return np.linalg.norm(np.array(self.end) - np.array(self.start))

    def __lt__(self, other):
        return self.time_delay < other.time_delay

    def to_dict(self):
        """Convert to dictionary. Heights will be added later in final output step."""
        return {
            "start": self.start,
            "end": self.end,
            "time_delay": self.time_delay,
            "pipe_type": self.metadata.get("pipe_type", "side")
        }

class Building:
    """Represents a building as a rotated rectangle."""
    def __init__(self, center, width, height, angle, corners, building_type="residential"):
        self.center = center
        self.width = width
        self.height = height
        self.angle = angle  # Store rotation angle in degrees
        self.corners = corners  # Store actual corner coordinates
        self.building_type = building_type

    def to_dict(self):
        """Convert to dictionary. Heights will be added later in final output step."""
        return {
            "center": self.center,
            "width": self.width,
            "height": self.height,
            "angle": self.angle,
            "corners": self.corners,
            "building_type": self.building_type
        }

class CityGenerator:
    """Procedurally generates a city road network with terrain heights."""
    def __init__(self, map_size=(2000, 2000), seed=None, template="default"):
        self.map_size = map_size
        self.template = template
        
        # Store the active template for reference EARLY
        self.active_template = template

        # Apply the selected template to the CONFIG
        global CONFIG
        CONFIG = BASE_CONFIG.copy()  # Start with base config
        
        # Apply template-specific settings
        if template in CITY_TEMPLATES:
            for key, value in CITY_TEMPLATES[template].items():
                CONFIG[key] = value
        
        # Calculate scaling factor based on map size
        # Use 2000x2000 as the reference size (scale factor = 1.0)
        reference_area = 2000 * 2000
        current_area = map_size[0] * map_size[1]
        self.area_scale_factor = current_area / reference_area
        self.linear_scale_factor = (current_area / reference_area) ** 0.5
        
        # Apply scaling to CONFIG parameters
        self._apply_scaling_to_config()
        
        # If user does not provide a seed, generate a random one
        if seed is None:
            seed = random.randint(0, 2**12 - 1)
        self.seed = seed

        # Ensure np.random uses this seed
        np.random.seed(self.seed)

        # Where this seed's terrain lies in the noise field. pnoise2's own
        # `base` cannot select it: the library adds it to an index into its
        # 512-entry permutation table unchecked, so any base above 1 reads
        # memory past the table (a different terrain per build of the
        # library) and a large one crashes the process. An offset of the
        # coordinates within one period of the noise (256) gives every seed a
        # terrain of its own, from a generator of its own so that the
        # np.random sequence above stays as it was.
        terrain = random.Random(self.seed)
        self.terrain_offset = (terrain.uniform(0, 256), terrain.uniform(0, 256))

        self.road_network = []
        self.buildings = []
        self.priority_queue = []
        self.intersection_count = {}  # Track how many roads connect at each coordinate

    def _apply_scaling_to_config(self):
        """Apply scaling factors to configuration parameters based on map size."""
        # Scale number of highways based on area (more highways for larger areas)
        CONFIG["num_highways"] = max(1, int(CONFIG["num_highways"] * self.area_scale_factor ** 0.7))
        
        # Scale road lengths based on linear dimensions
        CONFIG["highway_min_length"] = int(CONFIG["highway_min_length"] * self.linear_scale_factor)
        CONFIG["highway_max_length"] = int(CONFIG["highway_max_length"] * self.linear_scale_factor)
        CONFIG["side_road_min_length"] = int(CONFIG["side_road_min_length"] * self.linear_scale_factor)
        CONFIG["side_road_max_length"] = int(CONFIG["side_road_max_length"] * self.linear_scale_factor)
        
        # Scale snap distances
        CONFIG["intersection_snap_distance"] = int(CONFIG["intersection_snap_distance"] * self.linear_scale_factor)
        CONFIG["highway_snap_distance"] = int(CONFIG["highway_snap_distance"] * self.linear_scale_factor)
        CONFIG["min_intersection_separation"] = CONFIG["min_intersection_separation"] * self.linear_scale_factor
        
        # Scale terrain parameters
        CONFIG["height_noise_scale"] = int(CONFIG["height_noise_scale"] * self.linear_scale_factor)
        
        # Scale max iterations to allow for more roads in larger maps
        CONFIG["max_iterations"] = int(CONFIG["max_iterations"] * self.area_scale_factor ** 0.6)
        
        # Ensure minimum values
        CONFIG["num_highways"] = max(1, CONFIG["num_highways"])
        CONFIG["highway_min_length"] = max(50, CONFIG["highway_min_length"])
        CONFIG["highway_max_length"] = max(CONFIG["highway_min_length"] + 50, CONFIG["highway_max_length"])
        CONFIG["side_road_min_length"] = max(30, CONFIG["side_road_min_length"])
        CONFIG["side_road_max_length"] = max(CONFIG["side_road_min_length"] + 30, CONFIG["side_road_max_length"])
        CONFIG["max_iterations"] = max(50, CONFIG["max_iterations"])

    def _get_terrain_height(self, x, y):
        """
        Compute terrain height at (x, y) using Perlin noise.
        Scale and amplitude come from CONFIG.
        """
        scale = CONFIG["height_noise_scale"]
        octaves = CONFIG["height_octaves"]
        amplitude = CONFIG["height_amplitude"]
        # Perlin noise returns ~[-1..1], so shift to [0..1], then multiply by amplitude
        offset_x, offset_y = self.terrain_offset
        noise_val = pnoise2(x / scale + offset_x, y / scale + offset_y, octaves=octaves)
        return (noise_val + 1) / 2 * amplitude

    def _add_segment(self, segment):
        """Add a road segment to the network, tracking intersections."""
        if segment not in self.road_network:
            self.road_network.append(segment)
            self.intersection_count[segment.start] = self.intersection_count.get(segment.start, 0) + 1
            self.intersection_count[segment.end] = self.intersection_count.get(segment.end, 0) + 1

    def _apply_local_constraints(self, segment):
        """Ensure new roads follow constraints: intersection handling, snapping, and merging."""
        new_line = LineString([segment.start, segment.end])
        min_distance = CONFIG["highway_snap_distance"] if segment.metadata.get("pipe_type") == "main" else CONFIG["intersection_snap_distance"]

        for road in self.road_network:
            road_line = LineString([road.start, road.end])

            # 1️⃣ Intersection Handling
            if new_line.intersects(road_line):
                intersection = new_line.intersection(road_line)
                if intersection.geom_type == 'Point':
                    intersection_point = tuple(intersection.coords[0])

                    # Skip if intersection is at the road's existing endpoint
                    if intersection_point in [road.start, road.end]:
                        continue

                    # Check if we already have an intersection super close
                    if any(np.linalg.norm(np.array(intersection_point) - np.array(pt)) < CONFIG["min_intersection_separation"] for pt in self.intersection_count.keys()):
                        return False

                    # Handle different pipe types:
                    if road.metadata.get("pipe_type") == "main" and segment.metadata.get("pipe_type") == "main":
                        # Main vs. Main: Allow intersection and split both roads to create proper junction
                        self._split_road(road, intersection_point)
                        segment.end = intersection_point
                        return True

                    if road.metadata.get("pipe_type") == "main" and segment.metadata.get("pipe_type") != "main":
                        # Existing is main, new is side/building connection => split main road and connect
                        self._split_road(road, intersection_point)
                        segment.end = intersection_point
                        return True

                    if road.metadata.get("pipe_type") != "main" and segment.metadata.get("pipe_type") == "main":
                        # Existing is side, new is main => split the side road
                        self._split_road(road, intersection_point)
                        return True

                    if road.metadata.get("pipe_type") != "main" and segment.metadata.get("pipe_type") != "main":
                        # Both are side (or building connection) => normal intersection splitting
                        self._split_road(road, intersection_point)
                        segment.end = intersection_point
                        return True

            # 2️⃣ Snap to Close Roads
            dist_to_end = Point(segment.end).distance(Point(road.end))
            dist_to_start_point = Point(segment.end).distance(Point(road.start))
            
            # Snap to the closest endpoint
            if dist_to_end < min_distance and dist_to_end <= dist_to_start_point:
                segment.end = road.end
                return True
            elif dist_to_start_point < min_distance:
                segment.end = road.start
                return True

        return True

    def _split_road(self, road, intersection_point):
        """Split the existing road into two segments at intersection_point."""
        metadata_copy = road.metadata.copy()

        new_segment1 = RoadSegment(road.start, intersection_point, road.time_delay, metadata_copy)
        new_segment2 = RoadSegment(intersection_point, road.end, road.time_delay, metadata_copy)

        if road in self.road_network:
            self.road_network.remove(road)
        self.road_network.append(new_segment1)
        self.road_network.append(new_segment2)

        heapq.heappush(self.priority_queue, (new_segment1.time_delay, new_segment1))
        heapq.heappush(self.priority_queue, (new_segment2.time_delay, new_segment2))

    def _angle_between(self, v1, v2):
        dot = np.dot(v1, v2)
        mag = np.linalg.norm(v1) * np.linalg.norm(v2)
        if mag < 1e-8:
            return 180.0
        return np.degrees(np.arccos(np.clip(dot / mag, -1.0, 1.0)))

    def _is_too_close_in_angle(self, origin, new_direction, angle_threshold=20):
        """Check if new_direction is within angle_threshold of an existing road from 'origin'."""
        for road in self.road_network:
            if road.start == origin or road.end == origin:
                existing_dir = np.array(road.end) - np.array(road.start)
                angle_diff = self._angle_between(existing_dir, new_direction)
                if abs(angle_diff) < angle_threshold:
                    return True
        return False

    def _generate_new_branches(self, segment):
        """Generate new road segments from existing ones."""
        new_segments = []
        direction = np.array(segment.end) - np.array(segment.start)
        norm = np.linalg.norm(direction)
        if norm == 0:
            return new_segments
        direction = direction / norm

        # 🚨 Prevent Overgrowth from Intersections
        max_roads = 2 if segment.metadata.get("pipe_type") == "main" else 4
        if self.intersection_count.get(segment.end, 0) >= max_roads:
            return new_segments

        # 📏 Extend Straight if Main
        if segment.metadata.get("pipe_type") == "main":
            angle = np.random.randint(CONFIG["highway_branch_angle_range"][0],
                                      CONFIG["highway_branch_angle_range"][1] + 1)
                                      
            # Mountain and historic cities have more winding roads following terrain
            if self.active_template in ["mountain", "historic"] and np.random.random() < 0.7:
                # Perturb angle more based on local terrain gradient
                x, y = segment.end
                dx = self._get_terrain_height(x + 10, y) - self._get_terrain_height(x - 10, y)
                dy = self._get_terrain_height(x, y + 10) - self._get_terrain_height(x, y - 10)
                terrain_angle = np.degrees(np.arctan2(dy, dx))
                angle = angle + terrain_angle * 0.5  # 50% influence from terrain
                
            rotation_matrix = np.array([
                [np.cos(np.radians(angle)), -np.sin(np.radians(angle))],
                [np.sin(np.radians(angle)),  np.cos(np.radians(angle))]
            ])
            direction_main = rotation_matrix @ direction
            length_main = np.random.randint(CONFIG["highway_min_length"], CONFIG["highway_max_length"] + 1)
            new_end_main = tuple(np.array(segment.end) + direction_main * length_main)
            new_segments.append(RoadSegment(segment.end, new_end_main, segment.time_delay + 1, {"pipe_type": "main"}))

        # 🌟 Perpendicular Branching (side roads)
        if np.random.random() < CONFIG["branch_probability"]:
            # Template-specific branching patterns
            if self.active_template == "historic":
                # Historic: more varied angles and occasional small alleys
                angles = [np.random.randint(70, 110), np.random.randint(-110, -70)]
                # Add occasional small alley
                if np.random.random() < 0.3:
                    angles.append(np.random.randint(-30, 30))
            elif self.active_template == "mountain":
                # Mountain: roads that follow terrain contours more
                angles = [np.random.randint(70, 110), np.random.randint(-110, -70)]
                # Adjust based on surrounding terrain
                x, y = segment.end
                dx = self._get_terrain_height(x + 10, y) - self._get_terrain_height(x - 10, y)
                dy = self._get_terrain_height(x, y + 10) - self._get_terrain_height(x, y - 10)
                terrain_angle = np.degrees(np.arctan2(dy, dx))
                # Align one road along terrain contour
                angles.append(terrain_angle + 90)  # Perpendicular to gradient = along contour
            else:  # default and metropolis
                # Standard perpendicular with small variation
                angles = [90, -90]
            
            for base_angle in angles:
                variation = np.random.randint(CONFIG["side_road_branch_variation"][0],
                                          CONFIG["side_road_branch_variation"][1] + 1)
                angle = base_angle + variation
                rotation_matrix = np.array([
                    [np.cos(np.radians(angle)), -np.sin(np.radians(angle))],
                    [np.sin(np.radians(angle)),  np.cos(np.radians(angle))]
                ])
                new_dir = rotation_matrix @ direction
                if not self._is_too_close_in_angle(segment.end, new_dir, angle_threshold=20):
                    length_side = np.random.randint(CONFIG["side_road_min_length"], CONFIG["side_road_max_length"] + 1)
                    new_end_side = tuple(np.array(segment.end) + new_dir * length_side)
                    new_segments.append(RoadSegment(segment.end, new_end_side, segment.time_delay + 1, {"pipe_type": "side"}))

        return new_segments

    def _get_start_point_and_base_angle(self, d, width, height):
        """Given a distance d along the perimeter, return the start point and base angle pointing into the map."""
        if d < width:
            # Bottom edge: start moves from left to right, point upward
            return (d, 0), 90
        elif d < width + height:
            # Right edge: start moves from bottom to top, point leftward
            d_prime = d - width
            return (width, d_prime), 180
        elif d < 2 * width + height:
            # Top edge: start moves from right to left, point downward
            d_prime = d - (width + height)
            return (width - d_prime, height), -90
        else:
            # Left edge: start moves from top to bottom, point rightward
            d_prime = d - (2 * width + height)
            return (0, height - d_prime), 0

    def _generate_main_roads(self):
        """Create structured main roads (previously highways) as the backbone of the city."""
        # Different highway layout based on template
        if self.active_template == "metropolis":
            self._generate_metropolis_grid()
        elif self.active_template == "historic":
            self._generate_historic_highways()
        else:  # Default, mountain
            num_main = CONFIG["num_highways"]
            width, height = self.map_size
            perimeter = 2 * (width + height)
            
            # Evenly distribute starting positions along the perimeter.
            center_x, center_y = width / 2, height / 2
            for i in range(num_main):
                d = (i + 1) * perimeter / (num_main + 1)
                start, base_angle = self._get_start_point_and_base_angle(d, width, height)
                
                # Bias highways to point toward center for better connectivity
                center_direction = np.array([center_x - start[0], center_y - start[1]])
                center_direction = center_direction / np.linalg.norm(center_direction)
                center_angle = np.degrees(np.arctan2(center_direction[1], center_direction[0]))
                
                # Blend base angle with center-pointing angle
                blend_factor = 0.6  # 60% toward center, 40% original direction
                blended_angle = base_angle * (1 - blend_factor) + center_angle * blend_factor
                
                # Add a small random variation to the blended angle.
                var = np.random.randint(CONFIG["highway_branch_angle_range"][0],
                                        CONFIG["highway_branch_angle_range"][1] + 1)
                angle = blended_angle + var
                direction = np.array([np.cos(np.radians(angle)), np.sin(np.radians(angle))])
                length = np.random.randint(CONFIG["highway_min_length"], CONFIG["highway_max_length"] + 1)
                end = tuple(np.array(start) + direction * length)
                highway_segment = RoadSegment(start, end, 0, {"highway": True, "pipe_type": "main"})
                self.road_network.append(highway_segment)
                self.intersection_count[highway_segment.start] = 1
                self.intersection_count[highway_segment.end] = 1
                heapq.heappush(self.priority_queue, (highway_segment.time_delay, highway_segment))

    def _generate_metropolis_grid(self):
        """Generate island-like districts connected by highways in a network pattern."""
        width, height = self.map_size
        center_x, center_y = width / 2, height / 2
        
        # Get district configuration
        num_districts = CONFIG.get("num_districts", 6)
        district_size_min = CONFIG.get("district_size_min", 300) * self.linear_scale_factor ** 0.4
        district_size_max = CONFIG.get("district_size_max", 600) * self.linear_scale_factor ** 0.4
        
        self.grid_intersections = []
        self.district_centers = []
        self.district_sizes = []
        
        # Generate variable district sizes
        for i in range(num_districts):
            district_size = np.random.randint(int(district_size_min), int(district_size_max) + 1)
            self.district_sizes.append(district_size)
        
        # Generate district positions as scattered islands  
        district_positions = self._generate_district_island_positions(center_x, center_y, num_districts, max(self.district_sizes))
        
        # Generate individual district grids (each district is a grid island)
        for i, (district_x, district_y) in enumerate(district_positions):
            district_size = self.district_sizes[i]
            self._generate_single_district_grid(district_x, district_y, district_size)
            self.district_centers.append((district_x + district_size/2, district_y + district_size/2))
        
        # Generate highways connecting districts in a network pattern
        self._generate_district_highway_network(self.district_centers)
        
        # Add roundabouts to grid intersections
        self._add_roundabouts_to_grid()
    
    def _generate_district_island_positions(self, center_x, center_y, num_districts, district_size):
        """Generate positions for districts as scattered islands with organic placement."""
        positions = []
        
        # Get spacing parameters from config
        spacing_factor = CONFIG.get("island_spacing_factor", 1.8)
        min_distance = CONFIG.get("min_island_distance", 200) * self.linear_scale_factor ** 0.5
        
        # Calculate separation based on district size and spacing factor
        separation = max(district_size * spacing_factor, min_distance)
        
        # Use organic scattering with randomization instead of rigid patterns
        return self._generate_organic_district_positions(center_x, center_y, num_districts, district_size, separation)

        
        return positions
    
    def _generate_organic_district_positions(self, center_x, center_y, num_districts, district_size, separation):
        """Generate organically scattered district positions avoiding rigid grids."""
        positions = []
        max_attempts = 150
        
        # Always start with one district near center
        positions.append((center_x - district_size/2, center_y - district_size/2))
        
        # For remaining districts, use organic placement with anti-linear logic
        for district_idx in range(1, num_districts):
            best_position = None
            best_score = -1
            
            for attempt in range(max_attempts):
                # Generate candidate position with spiral-like expansion to avoid lines
                base_angle = (district_idx * 137.5) % 360  # Golden angle for spiral distribution
                angle_noise = np.random.uniform(-45, 45)   # Random variation
                angle = np.radians(base_angle + angle_noise)
                
                # Variable radius to create clusters and gaps
                radius_base = separation * (0.8 + district_idx * 0.4)
                radius_noise = np.random.uniform(0.6, 1.4)
                search_radius = radius_base * radius_noise
                
                candidate_x = center_x + search_radius * np.cos(angle) - district_size/2
                candidate_y = center_y + search_radius * np.sin(angle) - district_size/2
                candidate_pos = (candidate_x, candidate_y)
                
                # Check if position is valid (not too close to existing districts)
                valid = True
                min_dist = float('inf')
                
                for existing_pos in positions:
                    dist = np.linalg.norm(np.array(candidate_pos) - np.array(existing_pos))
                    min_dist = min(min_dist, dist)
                    if dist < separation * 0.8:  # Minimum distance check
                        valid = False
                        break
                
                if valid:
                    # Score based on distance from existing districts (prefer not too close, not too far)
                    ideal_distance = separation * 1.1
                    distance_score = 1.0 / (1.0 + abs(min_dist - ideal_distance) / ideal_distance)
                    
                    # Strong penalty for creating lines (horizontal, vertical, diagonal)
                    if len(positions) >= 2:
                        line_penalty = 0
                        for i in range(len(positions)):
                            for j in range(i+1, len(positions)):
                                # Check if three points form a line
                                p1 = np.array(positions[i])
                                p2 = np.array(positions[j])
                                p3 = np.array(candidate_pos)
                                
                                # Calculate angle between vectors
                                vec1 = p2 - p1
                                vec2 = p3 - p1
                                if np.linalg.norm(vec1) > 0 and np.linalg.norm(vec2) > 0:
                                    angle = np.arccos(np.clip(np.dot(vec1, vec2) / (np.linalg.norm(vec1) * np.linalg.norm(vec2)), -1, 1))
                                    angle_deg = np.degrees(angle)
                                    
                                    # Heavy penalty for near-linear arrangements (0°, 45°, 90°, 135°, 180°)
                                    problem_angles = [0, 45, 90, 135, 180]
                                    for problem_angle in problem_angles:
                                        if abs(angle_deg - problem_angle) < 15:  # Within 15 degrees
                                            line_penalty += 0.8
                                
                        # Convert penalty to score (lower penalty = higher score)
                        angle_variety_score = max(0, 1.0 - line_penalty / (len(positions) * 2))
                    else:
                        angle_variety_score = 1.0
                    
                    total_score = distance_score * 0.7 + angle_variety_score * 0.3
                    
                    if total_score > best_score:
                        best_score = total_score
                        best_position = candidate_pos
            
            if best_position:
                positions.append(best_position)
            else:
                # Fallback: place at a safe distance from the last position
                if positions:
                    last_pos = positions[-1]
                    fallback_angle = np.random.uniform(0, 2 * np.pi)
                    fallback_x = last_pos[0] + separation * np.cos(fallback_angle)
                    fallback_y = last_pos[1] + separation * np.sin(fallback_angle)
                    positions.append((fallback_x, fallback_y))
        
        return positions
    
    def _generate_district_highway_network(self, district_centers):
        """Generate highways connecting districts in a hub-and-spoke + interconnected pattern."""
        highway_width = CONFIG.get("highway_width", 40)
        
        if len(district_centers) < 2:
            return
        
        # Create a minimum spanning tree to ensure all districts are connected
        # But also add extra connections for redundancy
        
        # Calculate distance matrix
        points = np.array(district_centers)
        distances = squareform(pdist(points))
        
        # Get MST connections
        mst = minimum_spanning_tree(distances).toarray()
        connections = set()
        
        # Add MST edges
        for i in range(len(district_centers)):
            for j in range(i + 1, len(district_centers)):
                if mst[i, j] > 0 or mst[j, i] > 0:
                    connections.add((i, j))
        
        # Add extra connections for redundancy (connect nearest neighbors)
        connection_density = CONFIG.get("highway_connection_density", 0.8)
        for i in range(len(district_centers)):
            # Find nearest neighbors not already connected
            nearest_indices = np.argsort(distances[i])
            connected_count = sum(1 for j in range(len(district_centers)) if (i, j) in connections or (j, i) in connections)
            
            # Calculate how many connections this district should have based on density
            target_connections = min(len(district_centers) - 1, int(len(district_centers) * connection_density))
            
            for j in nearest_indices[1:]:  # Skip self (index 0)
                if connected_count >= target_connections:
                    break
                if (i, j) not in connections and (j, i) not in connections:
                    # Add connection with some probability to create variation
                    if np.random.random() < 0.9:  # 90% chance to add available connection
                        connections.add((i, j))
                        connected_count += 1
        
        # Create highway roads for all connections - using edge connection points instead of centers
        for i, j in connections:
            start_center = district_centers[i]
            end_center = district_centers[j]
            
            # Calculate edge connection points instead of connecting centers
            district_size = CONFIG.get("district_size", 400)
            
            # Find the closest edge points between the two districts
            start_edge_point = self._get_district_edge_point(start_center, end_center, district_size)
            end_edge_point = self._get_district_edge_point(end_center, start_center, district_size)
            
            # Create curved highways for more organic look
            if np.random.random() < 0.4:  # 40% chance of curved highway
                self._create_curved_highway(start_edge_point, end_edge_point, highway_width)
            else:
                # Straight highway between edge points
                road = RoadSegment(start_edge_point, end_edge_point, 0, {
                    "highway": True,
                    "pipe_type": "main",
                    "road_type": "highway",
                    "width": highway_width
                })
                self.road_network.append(road)
                self.intersection_count[start_edge_point] = self.intersection_count.get(start_edge_point, 0) + 1
                self.intersection_count[end_edge_point] = self.intersection_count.get(end_edge_point, 0) + 1
                heapq.heappush(self.priority_queue, (road.time_delay, road))
    
    def _get_district_edge_point(self, district_center, target_center, district_size):
        """Get the edge point of a district that's closest to the target district."""
        district_x, district_y = district_center
        target_x, target_y = target_center
        
        # Calculate direction vector from district center to target
        direction_x = target_x - district_x
        direction_y = target_y - district_y
        
        # Normalize direction
        length = np.sqrt(direction_x**2 + direction_y**2)
        if length == 0:
            return district_center
            
        direction_x /= length
        direction_y /= length
        
        # Calculate edge point (half district size towards target)
        edge_x = district_x + direction_x * (district_size / 2)
        edge_y = district_y + direction_y * (district_size / 2)
        
        return (edge_x, edge_y)

    def _create_curved_highway(self, start_center, end_center, highway_width):
        """Create a curved highway between two points."""
        # Calculate midpoint and add perpendicular offset for curve
        mid_x = (start_center[0] + end_center[0]) / 2
        mid_y = (start_center[1] + end_center[1]) / 2
        
        # Calculate perpendicular direction
        dx = end_center[0] - start_center[0]
        dy = end_center[1] - start_center[1]
        length = np.sqrt(dx*dx + dy*dy)
        
        if length < 1:
            return  # Too short for curve
        
        # Normalize and get perpendicular
        dx_norm = dx / length
        dy_norm = dy / length
        perp_x = -dy_norm
        perp_y = dx_norm
        
        # Add curve offset (random direction and magnitude)
        curve_offset = np.random.uniform(50, 150) * self.linear_scale_factor ** 0.3
        curve_direction = 1 if np.random.random() < 0.5 else -1
        
        curve_point = (
            mid_x + perp_x * curve_offset * curve_direction,
            mid_y + perp_y * curve_offset * curve_direction
        )
        
        # Create two road segments for the curve
        road1 = RoadSegment(start_center, curve_point, 0, {
            "highway": True,
            "pipe_type": "main",
            "road_type": "highway",
            "width": highway_width
        })
        road2 = RoadSegment(curve_point, end_center, 0, {
            "highway": True,
            "pipe_type": "main", 
            "road_type": "highway",
            "width": highway_width
        })
        
        self.road_network.extend([road1, road2])
        self.intersection_count[start_center] = self.intersection_count.get(start_center, 0) + 1
        self.intersection_count[curve_point] = self.intersection_count.get(curve_point, 0) + 2
        self.intersection_count[end_center] = self.intersection_count.get(end_center, 0) + 1
        
        heapq.heappush(self.priority_queue, (road1.time_delay, road1))
        heapq.heappush(self.priority_queue, (road2.time_delay, road2))
    
    def _generate_single_district_grid(self, district_x, district_y, district_size):
        """Generate a grid within a single district with variable size."""
        # Variable grid size per district based on district size
        grid_blocks_min = CONFIG.get("grid_blocks_per_district_min", 3)
        grid_blocks_max = CONFIG.get("grid_blocks_per_district_max", 10)
        
        # Scale grid blocks based on district size
        # 300-as district -> 3-4 blocks, 600-as -> 8-10 blocks
        size_ratio = (district_size - 300) / (600 - 300)  # 0.0 - 1.0
        size_ratio = max(0, min(1, size_ratio))  # Clamp to 0-1
        
        grid_blocks_range = grid_blocks_max - grid_blocks_min
        target_blocks = grid_blocks_min + int(size_ratio * grid_blocks_range)
        grid_blocks = target_blocks + np.random.randint(-1, 2)  # +/- 1 variáció
        grid_blocks = max(grid_blocks_min, min(grid_blocks_max, grid_blocks))
        
        # Ensure minimum block size for buildings (at least 120 units for houses)
        min_block_size = 120 * self.linear_scale_factor ** 0.3
        calculated_block_size = district_size / grid_blocks
        
        # If calculated block size is too small, reduce grid blocks
        if calculated_block_size < min_block_size:
            grid_blocks = max(3, int(district_size / min_block_size))
            block_size = district_size / grid_blocks
        else:
            block_size = calculated_block_size
        
        # Generate vertical streets within district
        for i in range(grid_blocks + 1):
            x = district_x + i * block_size
            start_point = (x, district_y)
            end_point = (x, district_y + district_size)
            
            # Main avenues are wider (every 3rd street or boundary)
            is_avenue = (i == 0 or i == grid_blocks or i % 3 == 0)
            road_type = "main" if is_avenue else "side"
            
            road = RoadSegment(start_point, end_point, 0, {
                "highway": is_avenue,
                "pipe_type": road_type,
                "road_type": "avenue"
            })
            self.road_network.append(road)
            self.intersection_count[start_point] = 1
            self.intersection_count[end_point] = 1
            heapq.heappush(self.priority_queue, (road.time_delay, road))
            
            # Collect intersections for roundabouts
            for j in range(grid_blocks + 1):
                y = district_y + j * block_size
                intersection = (x, y)
                if intersection not in self.grid_intersections:
                    self.grid_intersections.append(intersection)
        
        # Generate horizontal streets within district  
        for j in range(grid_blocks + 1):
            y = district_y + j * block_size
            start_point = (district_x, y)
            end_point = (district_x + district_size, y)
            
            # Main avenues are wider (every 3rd street or boundary)
            is_avenue = (j == 0 or j == grid_blocks or j % 3 == 0)
            road_type = "main" if is_avenue else "side"
            
            road = RoadSegment(start_point, end_point, 0, {
                "highway": is_avenue,
                "pipe_type": road_type, 
                "road_type": "street"
            })
            self.road_network.append(road)
            self.intersection_count[start_point] = 1 
            self.intersection_count[end_point] = 1
            heapq.heappush(self.priority_queue, (road.time_delay, road))
        
        # Mark all intersections in this district
        for i in range(grid_blocks + 1):
            for j in range(grid_blocks + 1):
                x = district_x + i * block_size
                y = district_y + j * block_size
                self.intersection_count[(x, y)] = self.intersection_count.get((x, y), 0) + 2
    


    def _add_roundabouts_to_grid(self):
        """Add roundabouts with varying sizes to selected grid intersections."""
        if not hasattr(self, 'grid_intersections'):
            return
            
        min_radius = CONFIG.get("roundabout_radius_min", 15) * self.linear_scale_factor ** 0.2
        max_radius = CONFIG.get("roundabout_radius_max", 40) * self.linear_scale_factor ** 0.2
        roundabout_prob = CONFIG.get("roundabout_probability", 0.5)
        
        for intersection in self.grid_intersections:
            if np.random.random() < roundabout_prob:
                # Vary roundabout size - larger ones at major intersections
                radius = np.random.uniform(min_radius, max_radius)
                self._create_roundabout_at_intersection(intersection, radius)
    
    def _create_roundabout_at_intersection(self, center, radius):
        """Create a circular roundabout at the given intersection."""
        center_x, center_y = center
        num_points = 8  # 8-sided roundabout for smoother appearance
        
        # Generate roundabout points
        roundabout_points = []
        for i in range(num_points):
            angle = i * 2 * np.pi / num_points
            x = center_x + radius * np.cos(angle)
            y = center_y + radius * np.sin(angle)
            roundabout_points.append((x, y))
        
        # Create roundabout segments
        for i in range(num_points):
            start = roundabout_points[i]
            end = roundabout_points[(i + 1) % num_points]
            roundabout_segment = RoadSegment(start, end, 0, 
                                           {"pipe_type": "roundabout", "highway": False, "roundabout_center": center})
            self.road_network.append(roundabout_segment)
            self.intersection_count[start] = self.intersection_count.get(start, 0) + 1
            self.intersection_count[end] = self.intersection_count.get(end, 0) + 1
    
    def _determine_metropolitan_building_type(self, building_center, width, height, existing_buildings):
        """Determine building type based on metropolitan zoning system."""
        if self.active_template != "metropolis":
            # Fallback to original logic for non-metropolis templates
            return self._determine_building_type_original(building_center, width, height, existing_buildings)
        
        # Calculate distance from city center
        center_x, center_y = self.map_size[0] / 2, self.map_size[1] / 2
        distance_from_center = np.linalg.norm(np.array(building_center) - np.array([center_x, center_y]))
        max_distance = min(self.map_size) / 2  # Radius of the city
        normalized_distance = distance_from_center / max_distance
        
        # Get zone configuration from CONFIG
        central_zone = CONFIG.get("central_zone_radius", 0.3)
        residential_zone = CONFIG.get("residential_zone_radius", 0.7) 
        industrial_zone_start = CONFIG.get("industrial_zone_start", 0.75)
        
        area = width * height
        large_building_threshold = 8000 * (self.linear_scale_factor ** 0.6)
        
        # Metropolitan zoning logic
        if normalized_distance <= central_zone:
            # Central Business District - high-rise commercial and offices
            if area > large_building_threshold:
                return np.random.choice(["office_tower", "commercial_building", "hotel"], p=[0.5, 0.3, 0.2])
            else:
                return np.random.choice(["commercial_building", "office_building", "restaurant"], p=[0.4, 0.4, 0.2])
                
        elif normalized_distance <= residential_zone:
            # Dense residential zone with some local commercial
            if area > large_building_threshold:
                return np.random.choice(["apartment_building", "residential_complex", "shopping_center"], p=[0.6, 0.2, 0.2])
            else:
                return np.random.choice(["apartment_building", "residential", "local_shop"], p=[0.5, 0.3, 0.2])
                
        elif normalized_distance >= industrial_zone_start:
            # Industrial/commercial outskirts
            if area > large_building_threshold:
                return np.random.choice(["industrial_building", "warehouse", "distribution_center"], p=[0.4, 0.4, 0.2])
            else:
                return np.random.choice(["industrial_building", "small_factory", "storage"], p=[0.4, 0.3, 0.3])
        else:
            # Mixed suburban zone
            return np.random.choice(["residential", "apartment_building", "commercial_building", "public_institution"], 
                                  p=[0.4, 0.3, 0.2, 0.1])
    
    def _determine_building_type_original(self, building_center, width, height, existing_buildings):
        """Original building type determination logic for non-metropolis templates."""
        # Extract existing logic for other templates
        highways = [road for road in self.road_network if road.metadata.get("highway", False)]
        highway_lines = [LineString([road.start, road.end]) for road in highways]
        
        # 1. Distance to highway (commercial/industrial near highways)
        min_highway_dist = float('inf')
        for highway in highway_lines:
            dist = highway.distance(Point(building_center))
            min_highway_dist = min(min_highway_dist, dist)
        
        # 2. Building size (larger = more likely commercial/industrial)
        area = width * height
        
        # 3. Nearby buildings (clustering effect)
        cluster_distance = 300 * self.linear_scale_factor ** 0.5  # Scale clustering distance
        nearby_buildings = [b for b in existing_buildings 
                           if np.linalg.norm(np.array(b.center) - building_center) < cluster_distance]
        nearby_types = [b.building_type for b in nearby_buildings]
        
        # Calculate type probabilities - adjust based on template
        commercial_probability = 0.1  # Base probability
        industrial_probability = 0.05  # Base probability
        public_probability = 0.05  # Base probability
        apartment_probability = 0.2  # Base probability
        
        # Template-specific building type distributions
        if self.active_template == "historic":
            public_probability += 0.1
        elif self.active_template == "mountain":
            industrial_probability -= 0.03
            commercial_probability -= 0.05
        
        # Adjust based on highway proximity (scale distances with map size)
        close_highway_dist = 100 * self.linear_scale_factor ** 0.5
        medium_highway_dist = 300 * self.linear_scale_factor ** 0.5
        if min_highway_dist < close_highway_dist:
            commercial_probability += 0.4
            industrial_probability += 0.2
        elif min_highway_dist < medium_highway_dist:
            commercial_probability += 0.2
            
        # Adjust based on building size (scale thresholds with map size)
        large_building_threshold = 10000 * (self.linear_scale_factor ** 0.6)
        medium_building_threshold = 5000 * (self.linear_scale_factor ** 0.6)
        if area > large_building_threshold:  # Very large building
            industrial_probability += 0.4
            commercial_probability += 0.2
            apartment_probability += 0.3
        elif area > medium_building_threshold:  # Large building
            commercial_probability += 0.3
            apartment_probability += 0.4
            
        # Adjust based on clustering (enhance existing patterns)
        if nearby_types:
            type_counts = {}
            for t in nearby_types:
                type_counts[t] = type_counts.get(t, 0) + 1
            most_common = max(type_counts, key=type_counts.get)
            if most_common == "commercial_building":
                commercial_probability += 0.3
            elif most_common == "industrial_building":
                industrial_probability += 0.3
            elif most_common == "apartment_building":
                apartment_probability += 0.3
            elif most_common == "public_institution":
                public_probability += 0.3
        
        # Determine final type
        residential_probability = 1.0 - (commercial_probability + industrial_probability + 
                                       public_probability + apartment_probability)
        residential_probability = max(0.1, residential_probability)  # Ensure minimum residential
        
        types = ["residential", "commercial_building", "industrial_building", 
                "public_institution", "apartment_building"]
        probabilities = [residential_probability, commercial_probability, industrial_probability, 
                        public_probability, apartment_probability]
        # Normalize probabilities
        probabilities = [p/sum(probabilities) for p in probabilities]
        
        return np.random.choice(types, p=probabilities)

    def _generate_historic_highways(self):
        """Generate an organic, medieval-like central hub with radiating roads."""
        width, height = self.map_size
        center_x, center_y = width/2, height/2
        num_roads = CONFIG["num_highways"]
        
        # Create a central point and radiating roads
        for i in range(num_roads):
            angle = (i * 360 / num_roads) + np.random.randint(-15, 15)  # Some organic variation
            direction = np.array([np.cos(np.radians(angle)), np.sin(np.radians(angle))])
            length = np.random.randint(CONFIG["highway_min_length"], CONFIG["highway_max_length"] + 1)
            
            # Roads start near center and go outward (scale center area with map size)
            center_offset = 50 * self.linear_scale_factor ** 0.5
            start = (center_x + direction[0] * center_offset, center_y + direction[1] * center_offset)
            end = (start[0] + direction[0] * length, start[1] + direction[1] * length)
            
            highway_segment = RoadSegment(start, end, 0, {"highway": True, "pipe_type": "main"})
            self.road_network.append(highway_segment)
            self.intersection_count[highway_segment.start] = 1
            self.intersection_count[highway_segment.end] = 1
            heapq.heappush(self.priority_queue, (highway_segment.time_delay, highway_segment))
            
        # Create a central ring road (scale ring radius with map size)
        ring_radius = 100 * self.linear_scale_factor ** 0.5
        num_points = 8
        ring_points = []
        
        for i in range(num_points):
            angle = i * 360 / num_points
            x = center_x + ring_radius * np.cos(np.radians(angle))
            y = center_y + ring_radius * np.sin(np.radians(angle))
            ring_points.append((x, y))
        
        # Connect ring points to form the ring road
        for i in range(num_points):
            start = ring_points[i]
            end = ring_points[(i + 1) % num_points]
            highway_segment = RoadSegment(start, end, 0, {"highway": True, "pipe_type": "main"})
            self.road_network.append(highway_segment)
            self.intersection_count[highway_segment.start] = 1
            self.intersection_count[highway_segment.end] = 1
            heapq.heappush(self.priority_queue, (highway_segment.time_delay, highway_segment))

    def _generate_buildings_along_roads(self):
        """Generate buildings along road segments with varied building types."""
        existing_buildings = []
        
        # Template-specific building densities (base values)
        if self.active_template == "metropolis":
            min_buildings = 8  # Még több épület
            max_buildings = 20  # Sokkal több épület
            building_size_min = 20
            building_size_max = 100  # Változatosabb épület méretek
        elif self.active_template == "historic":
            min_buildings = 2
            max_buildings = 4
            building_size_min = 20
            building_size_max = 80   # Smaller buildings
        elif self.active_template == "mountain":
            min_buildings = 1
            max_buildings = 3
            building_size_min = 20
            building_size_max = 100  # Varied sizes, fewer buildings
        else:  # default
            min_buildings = 2
            max_buildings = 5
            building_size_min = 25
            building_size_max = 120
        
        # Scale building parameters based on map size
        # For larger maps, we want more buildings per road but not necessarily larger buildings
        density_scale = self.area_scale_factor ** 0.4  # Moderate scaling for building density
        size_scale = self.linear_scale_factor ** 0.3   # Slight scaling for building sizes
        
        min_buildings = max(1, int(min_buildings * density_scale))
        max_buildings = max(min_buildings + 1, int(max_buildings * density_scale))
        building_size_min = max(15, int(building_size_min * size_scale))
        building_size_max = max(building_size_min + 20, int(building_size_max * size_scale))
        
        # Step 2: Generate buildings with type assignment
        for road in self.road_network:
            # Check if we should build on highways for metropolis template
            is_highway = road.metadata.get("highway", False)
            buildings_on_highways = CONFIG.get("buildings_on_highways", False)
            
            if is_highway and not buildings_on_highways:
                continue  # Skip highways unless specifically allowed

            # Adjust building count for highways (fewer buildings on highways)
            if is_highway:
                num_buildings = np.random.randint(max(1, min_buildings // 3), max(2, max_buildings // 3))
            else:
                num_buildings = np.random.randint(min_buildings, max_buildings)
            road_vector = np.array(road.end) - np.array(road.start)
            road_length = np.linalg.norm(road_vector)
            if road_length == 0:
                continue
            
            road_direction = road_vector / road_length
            perpendicular_vector = np.array([-road_direction[1], road_direction[0]])

            for _ in range(num_buildings):
                # Scale offset distance based on map size
                base_offset = int((np.random.randint(0, 50) + 5) * self.linear_scale_factor ** 0.5)
                offset_dist = max(5, base_offset)
                width_build = np.random.randint(building_size_min, building_size_max)
                height_build = np.random.randint(building_size_min, building_size_max)
                
                # Template-specific building shapes
                if self.active_template == "historic":
                    # Historic cities have more varied building orientations
                    aligned_probability = 0.4
                    # Make historic buildings more square-like on average
                    width_build = int(width_build * 0.8)
                    height_build = int(height_build * 0.8)
                else:
                    aligned_probability = 0.7

                # Ensure longer side is aligned with the road 70% of the time
                if np.random.random() < aligned_probability:
                    aligned_width, aligned_height = max(width_build, height_build), min(width_build, height_build)
                else:
                    aligned_width, aligned_height = min(width_build, height_build), max(width_build, height_build)

                side_multiplier = 1 if np.random.random() < 0.5 else -1
                offset = perpendicular_vector * offset_dist * side_multiplier

                # Randomly position the building along the road segment
                placement_factor = np.random.uniform(0.2, 0.8)
                point_along_road = np.array(road.start) + road_vector * placement_factor
                building_center = point_along_road + offset

                # Rotation angle matching road direction
                angle = math.degrees(math.atan2(road_vector[1], road_vector[0]))

                half_width = aligned_width / 2
                half_height = aligned_height / 2

                rotation_matrix = np.array([
                    [math.cos(np.radians(angle)), -math.sin(np.radians(angle))],
                    [math.sin(np.radians(angle)),  math.cos(np.radians(angle))]
                ])

                relative_corners = np.array([
                    [-half_width, -half_height],
                    [ half_width, -half_height],
                    [ half_width,  half_height],
                    [-half_width,  half_height]
                ])

                rotated_corners = [tuple(building_center + rotation_matrix @ corner) for corner in relative_corners]
                new_building_poly = Polygon(rotated_corners)

                # Check for intersections
                if any(new_building_poly.intersects(Polygon(b.corners)) for b in existing_buildings):
                    continue

                if any(new_building_poly.intersects(LineString([r.start, r.end])) for r in self.road_network):
                    continue

                # Determine building type based on metropolitan zoning
                building_type = self._determine_metropolitan_building_type(building_center, aligned_width, aligned_height, existing_buildings)
                
                # Create building with assigned type
                new_building = Building(tuple(building_center), aligned_width, aligned_height, 
                                       angle, rotated_corners, building_type=building_type)
                self.buildings.append(new_building)
                existing_buildings.append(new_building)

                # --- Road splitting and connection ---
                road_line = LineString([road.start, road.end])
                building_connection_point = road_line.interpolate(road_line.project(Point(building_center)))
                building_connection_point_coords = (building_connection_point.x, building_connection_point.y)

                # Check distance to endpoints to avoid tiny segments
                min_sep = CONFIG["min_intersection_separation"]
                if (Point(building_connection_point).distance(Point(road.start)) > min_sep and
                    Point(building_connection_point).distance(Point(road.end)) > min_sep):

                    # Split the road segment precisely at connection point
                    self._split_road(road, building_connection_point_coords)

                # Add building connection road segment
                connection_segment = RoadSegment(building_connection_point_coords, tuple(building_center), 0, {"pipe_type": "building connection"})
                self.road_network.append(connection_segment)

    def _find_connected_components(self):
        """Find all connected components in the road network."""
        # Build adjacency list
        adjacency = defaultdict(set)
        all_points = set()
        
        for road in self.road_network:
            start, end = road.start, road.end
            adjacency[start].add(end)
            adjacency[end].add(start)
            all_points.add(start)
            all_points.add(end)
        
        # Find connected components using DFS
        visited = set()
        components = []
        
        def dfs(point, component):
            if point in visited:
                return
            visited.add(point)
            component.add(point)
            for neighbor in adjacency[point]:
                dfs(neighbor, component)
        
        for point in all_points:
            if point not in visited:
                component = set()
                dfs(point, component)
                components.append(component)
        
        return components

    def _connect_disconnected_components(self):
        """Connect all disconnected components to ensure a single connected network."""
        components = self._find_connected_components()
        
        if len(components) <= 1:
            return  # Already connected
        
        # Sort components by size (largest first)
        components.sort(key=len, reverse=True)
        main_component = components[0]
        
        # Connect each smaller component to the main component
        for component in components[1:]:
            # Find the closest points between main component and this component
            min_distance = float('inf')
            best_main_point = None
            best_component_point = None
            
            for main_point in main_component:
                for comp_point in component:
                    distance = np.linalg.norm(np.array(main_point) - np.array(comp_point))
                    if distance < min_distance:
                        min_distance = distance
                        best_main_point = main_point
                        best_component_point = comp_point
            
            # Create a connecting road
            if best_main_point and best_component_point:
                connecting_road = RoadSegment(
                    best_main_point, 
                    best_component_point, 
                    0, 
                    {"pipe_type": "connector", "highway": False}
                )
                self.road_network.append(connecting_road)
                self.intersection_count[best_main_point] = self.intersection_count.get(best_main_point, 0) + 1
                self.intersection_count[best_component_point] = self.intersection_count.get(best_component_point, 0) + 1
                
                # Merge the component into the main component
                main_component.update(component)

    def connect_highways(self):
        """
        Connect main road endpoints using an MST approach.
        First, incorporate the connectivity of existing main road segments so that
        only disconnected main roads are connected by new segments.
        Then, adjust any side roads that cross the newly added main roads so that
        their free endpoints snap to the main road (avoiding crossing).
        """
        # 1. Extract unique main road endpoints.
        main_points = set()
        for road in self.road_network:
            if road.metadata.get("pipe_type") == "main":
                main_points.add(road.start)
                main_points.add(road.end)
        main_points = list(main_points)
        if len(main_points) < 2:
            return

        # 2. Initialize union-find with all main road endpoints.
        parent = {pt: pt for pt in main_points}

        def find(x):
            if parent[x] != x:
                parent[x] = find(parent[x])
            return parent[x]

        def union(x, y):
            parent[find(x)] = find(y)

        # 3. Union endpoints for each existing main road segment.
        for road in self.road_network:
            if road.metadata.get("pipe_type") == "main":
                if road.start in parent and road.end in parent:
                    union(road.start, road.end)

        # 4. Build all possible edges between main road endpoints.
        edges = []
        for i, p1 in enumerate(main_points):
            for p2 in main_points[i+1:]:
                distance = np.linalg.norm(np.array(p1) - np.array(p2))
                edges.append((distance, p1, p2))
        edges.sort(key=lambda x: x[0])

        # 5. Compute MST edges only connecting disconnected main road groups.
        mst_edges = []
        for dist, p1, p2 in edges:
            if find(p1) != find(p2):
                union(p1, p2)
                mst_edges.append((p1, p2))

        # 6. Add new main road segments from the MST if they don't already exist.
        new_mains = []
        for p1, p2 in mst_edges:
            exists = False
            for road in self.road_network:
                if road.metadata.get("pipe_type") == "main":
                    if (np.allclose(road.start, p1) and np.allclose(road.end, p2)) or \
                       (np.allclose(road.start, p2) and np.allclose(road.end, p1)):
                        exists = True
                        break
            if not exists:
                new_main = RoadSegment(p1, p2, 0, {"pipe_type": "main"})
                self.road_network.append(new_main)
                new_mains.append(new_main)
                self.intersection_count[p1] = self.intersection_count.get(p1, 0) + 1
                self.intersection_count[p2] = self.intersection_count.get(p2, 0) + 1

        # 7. Adjust side roads that cross any of the newly added main roads.
        for main_road in new_mains:
            main_line = LineString([main_road.start, main_road.end])
            for road in self.road_network:
                # Only check side roads.
                if road.metadata.get("pipe_type") != "side":
                    continue
                side_line = LineString([road.start, road.end])
                if side_line.crosses(main_line):
                    intersection = side_line.intersection(main_line)
                    if intersection.geom_type == "Point":
                        new_endpoint = (intersection.x, intersection.y)
                        # Snap the endpoint that is not the origin.
                        if not np.allclose(new_endpoint, road.start):
                            old_endpoint = road.end
                            road.end = new_endpoint
                            # Update intersection counts.
                            if old_endpoint in self.intersection_count:
                                self.intersection_count[old_endpoint] -= 1
                                if self.intersection_count[old_endpoint] <= 0:
                                    del self.intersection_count[old_endpoint]
                            self.intersection_count[new_endpoint] = self.intersection_count.get(new_endpoint, 0) + 1

    def assign_building_districts(self, n_clusters=3):
        """
        Clusters buildings into n_clusters using their center coordinates and assigns
        a district and a building type to each.
        """
        if not self.buildings:
            return

        # Scale number of clusters based on map size and number of buildings
        scaled_clusters = max(2, min(int(n_clusters * self.area_scale_factor ** 0.3), len(self.buildings) // 10))
        # KMeans cannot make more clusters than there are buildings (a tiny city can have one)
        scaled_clusters = min(scaled_clusters, len(self.buildings))
        
        coords = np.array([b.center for b in self.buildings])
        kmeans = KMeans(n_clusters=scaled_clusters, random_state=self.seed)
        labels = kmeans.fit_predict(coords)
        
        # Create district types that cycle through the basic types for larger maps
        base_districts = [
            {"district": "residential", "types": (["house", "apartment", "small_business"], [0.7, 0.2, 0.1])},
            {"district": "commercial",  "types": (["shop", "office", "restaurant"], [0.4, 0.4, 0.2])},
            {"district": "industrial",  "types": (["factory", "warehouse", "distribution_center"], [0.5, 0.3, 0.2])},
        ]
        
        district_building_types = {}
        for i in range(scaled_clusters):
            district_building_types[i] = base_districts[i % len(base_districts)]
        
        for i, building in enumerate(self.buildings):
            label = labels[i]
            mapping = district_building_types[label]
            building.district = mapping["district"]
            building.building_type = np.random.choice(mapping["types"][0], p=mapping["types"][1])

    def generate(self):
        """Run procedural road generation using a priority queue."""
        self._generate_main_roads()
        max_iterations = CONFIG["max_iterations"]

        for _ in range(max_iterations):
            if not self.priority_queue:
                break

            _, segment = heapq.heappop(self.priority_queue)
            self._add_segment(segment)
            new_roads = self._generate_new_branches(segment)

            for new_segment in new_roads:
                if self._apply_local_constraints(new_segment):
                    self._add_segment(new_segment)
                    heapq.heappush(self.priority_queue, (new_segment.time_delay, new_segment))

        self.connect_highways()
        self._connect_disconnected_components()
        self._generate_buildings_along_roads()
        
        # Generate additional dense building blocks for metropolis
        if self.active_template == "metropolis":
            self._generate_metropolis_building_blocks()
        
        self.assign_building_districts()

        return self.road_network

    def _generate_metropolis_building_blocks(self):
        """Generate dense building blocks within the grid system for metropolis."""
        if not hasattr(self, 'grid_intersections'):
            return
        
        # Find all grid blocks (rectangles formed by grid intersections)
        grid_blocks = self._identify_grid_blocks()
        
        for block in grid_blocks:
            # Fill each block with buildings
            self._fill_block_with_buildings(block)
    
    def _identify_grid_blocks(self):
        """Identify rectangular blocks formed by the grid system."""
        blocks = []
        
        # Sort intersections to form a grid structure
        x_coords = sorted(set(pt[0] for pt in self.grid_intersections))
        y_coords = sorted(set(pt[1] for pt in self.grid_intersections))
        
        # Create blocks from adjacent grid points
        for i in range(len(x_coords) - 1):
            for j in range(len(y_coords) - 1):
                # Block corners
                bottom_left = (x_coords[i], y_coords[j])
                bottom_right = (x_coords[i+1], y_coords[j])
                top_right = (x_coords[i+1], y_coords[j+1])
                top_left = (x_coords[i], y_coords[j+1])
                
                # Only add if all corners exist in our grid intersections
                if all(corner in self.grid_intersections for corner in [bottom_left, bottom_right, top_right, top_left]):
                    blocks.append([bottom_left, bottom_right, top_right, top_left])
        
        return blocks
    
    def _fill_block_with_buildings(self, block):
        """Fill a grid block with appropriately sized buildings."""
        # Calculate block dimensions
        width = abs(block[1][0] - block[0][0])
        height = abs(block[2][1] - block[1][1])
        
        # Skip very small blocks
        if width < 60 or height < 60:
            return
        
        # Add margin from roads
        margin = 15
        inner_width = width - 2 * margin
        inner_height = height - 2 * margin
        
        if inner_width <= 0 or inner_height <= 0:
            return
        
        # Calculate number of buildings that can fit
        building_size = np.random.randint(25, 45)  # Typical building size
        building_spacing = 8  # Space between buildings
        
        buildings_x = max(1, int(inner_width // (building_size + building_spacing)))
        buildings_y = max(1, int(inner_height // (building_size + building_spacing)))
        
        # Calculate actual spacing to distribute evenly
        if buildings_x > 1:
            actual_spacing_x = (inner_width - buildings_x * building_size) / (buildings_x - 1)
        else:
            actual_spacing_x = 0
            
        if buildings_y > 1:
            actual_spacing_y = (inner_height - buildings_y * building_size) / (buildings_y - 1)
        else:
            actual_spacing_y = 0
        
        # Generate buildings in grid pattern within block
        block_center_x = (block[0][0] + block[1][0]) / 2
        block_center_y = (block[0][1] + block[2][1]) / 2
        
        for i in range(buildings_x):
            for j in range(buildings_y):
                # Calculate building position
                x_offset = -inner_width/2 + building_size/2 + i * (building_size + actual_spacing_x)
                y_offset = -inner_height/2 + building_size/2 + j * (building_size + actual_spacing_y)
                
                building_center = (block_center_x + x_offset, block_center_y + y_offset)
                
                # Vary building size slightly
                actual_width = building_size + np.random.randint(-5, 6)
                actual_height = building_size + np.random.randint(-5, 6)
                
                # Random rotation (small angles for grid alignment)
                angle = np.random.uniform(-5, 5)
                
                # Create building corners
                half_width = actual_width / 2
                half_height = actual_height / 2
                
                rotation_matrix = np.array([
                    [math.cos(np.radians(angle)), -math.sin(np.radians(angle))],
                    [math.sin(np.radians(angle)),  math.cos(np.radians(angle))]
                ])
                
                relative_corners = np.array([
                    [-half_width, -half_height],
                    [ half_width, -half_height],
                    [ half_width,  half_height],
                    [-half_width,  half_height]
                ])
                
                rotated_corners = [tuple(building_center + rotation_matrix @ corner) for corner in relative_corners]
                new_building_poly = Polygon(rotated_corners)
                
                # Check for intersections with existing buildings
                if any(new_building_poly.intersects(Polygon(b.corners)) for b in self.buildings):
                    continue
                
                # Check for intersections with roads
                if any(new_building_poly.intersects(LineString([r.start, r.end])) for r in self.road_network):
                    continue
                
                # Determine building type
                building_type = self._determine_metropolitan_building_type(building_center, actual_width, actual_height, self.buildings)
                
                # Create and add building
                new_building = Building(building_center, actual_width, actual_height, 
                                      angle, rotated_corners, building_type=building_type)
                self.buildings.append(new_building)
