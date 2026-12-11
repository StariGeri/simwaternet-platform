import numpy as np
from collections import defaultdict

class BuildingConnector:
    """Class for connecting buildings to the road network"""
    
    def __init__(self, roads, buildings, simulation_data=None):
        """
        Initialize the BuildingConnector with roads and buildings
        
        Args:
            roads (list): List of road dictionaries with 'start' and 'end' coordinates
            buildings (list): List of building dictionaries with 'center' coordinates
        """
        self.roads = roads
        self.buildings = buildings
        self.junctions = set()
        self.road_splits = defaultdict(list)
        self.simulation_data = simulation_data
        
    def closest_point_on_road(self, start, end, point):
        """
        Find the closest point on a road segment to a given point
        
        Args:
            start (tuple): Start coordinates of the road
            end (tuple): End coordinates of the road
            point (tuple): Point coordinates to find closest point for
            
        Returns:
            tuple: (closest_point, t) where t is the interpolation factor (0 to 1)
        """
        start, end, point = np.array(start), np.array(end), np.array(point)
        road_vector = end - start
        point_vector = point - start
        squared_road_length = np.dot(road_vector, road_vector)  # Squared road length

        if squared_road_length == 0:
            return start.tolist(), 0.0

        # Formula to calculate how far is a point from a line
        t = np.dot(point_vector, road_vector) / squared_road_length
        t = max(0, min(1, t))  # Make sure that the point stays between the start and end point of the road

        closest = start + t * road_vector
        return closest.tolist(), t
    
    def interpolate_height(self, start_height, end_height, t):
        """
        Interpolate height at a point along a road segment
        
        Args:
            start_height (float): Height at start point
            end_height (float): Height at end point
            t (float): Interpolation factor (0 to 1)
            
        Returns:
            float: Interpolated height
        """
        return start_height + t * (end_height - start_height)
    
    def connect_buildings_to_roads(self):
        """
        Connect each building to the closest point on the nearest road
        
        Returns:
            list: Updated buildings with connection points
        """
        for building in self.buildings:
            building_center = tuple(building["center"])
            closest_road = None
            closest_distance = float("inf")
            closest_point = None
            closest_t = None

            for road in self.roads:
                start, end = tuple(road["start"]), tuple(road["end"])
                point_on_road, t = self.closest_point_on_road(start, end, building_center)
                dist = np.linalg.norm(np.array(building_center) - np.array(point_on_road))

                # Search for the smallest distance(closest point)
                if dist < closest_distance:
                    closest_distance = dist
                    closest_road = road
                    closest_point = point_on_road
                    closest_t = t

            if closest_point and closest_road:
                # Calculate interpolated height at connection point
                start_height = closest_road.get("start_height", 50.0)
                end_height = closest_road.get("end_height", 50.0)
                connection_height = self.interpolate_height(start_height, end_height, closest_t)
                
                # Store connection point with its height
                connection_point = {
                    "coordinates": closest_point,
                    "height": connection_height
                }
                
                self.junctions.add(tuple(closest_point))
                building["connection"] = closest_point
                self.road_splits[(tuple(closest_road["start"]), tuple(closest_road["end"]))].append(connection_point)
                
        return self.buildings
    
    def split_roads_at_connections(self):
        """
        Split roads at building connection points
        
        Returns:
            list: New road segments after splitting at connection points
        """
        new_roads = []

        for road in self.roads:
            start, end = tuple(road["start"]), tuple(road["end"])
            start_height = road.get("start_height", 50.0)
            end_height = road.get("end_height", 50.0)
            
            # Check if the road has any building connection
            if (start, end) in self.road_splits:
                # Sort split points by distance from start point
                split_points = sorted(self.road_splits[(start, end)],
                                    key=lambda p: np.linalg.norm(np.array(p["coordinates"]) - np.array(start)))
                
                # Reconstruct new roads with split points
                current_point = start
                current_height = start_height
                
                for split in split_points:
                    new_roads.append({
                        "id": len(new_roads) + 1,
                        "start": current_point, 
                        "end": split["coordinates"], 
                        "width": road.get("width", 1.0),
                        "road_type": road.get("road_type", "normal"),
                        "start_height": current_height,
                        "end_height": split["height"]
                    })
                    current_point = split["coordinates"]
                    current_height = split["height"]
                
                # Add the last segment
                new_roads.append({
                    "id": len(new_roads) + 1,
                    "start": current_point, 
                    "end": end,
                    "width": road.get("width", 1.0),
                    "road_type": road.get("road_type", "normal"),
                    "start_height": current_height,
                    "end_height": end_height
                })
            else:
                new_roads.append(road)

        return new_roads
    
    def add_break_junction(self, junction1, junction2, new_roads):
        """
        Add a pipe break junction by splitting the road between two junctions and saving the break point.
        
        Args:
            junction1 (tuple): Start junction coordinates.
            junction2 (tuple): End junction coordinates.
            
        Returns:
            dict: The break junction data.
        """
        j1 = self.simulation_data['junctions'][junction1]
        j2 = self.simulation_data['junctions'][junction2]
        
        coords1 = tuple(j1["coordinates"])
        coords2 = tuple(j2["coordinates"])
            
        # Find the road to break
        road_to_split = None
        for road in new_roads:
            start = tuple(road["start"])
            end = tuple(road["end"])
            
            if (start == coords1 and end == coords2) or (start == coords2 and end == coords1):
                road_to_split = road
                break
        
        if road_to_split is None:
            return {"error": "No road found between the given junctions."}

        # Calculate the break point (midpoint)
        midpoint_x = (j1["coordinates"][0] + j2["coordinates"][0]) / 2
        midpoint_y = (j1["coordinates"][1] + j2["coordinates"][1]) / 2
        midpoint = (midpoint_x, midpoint_y)

        # Interpolate height at the midpoint
        start_height = road_to_split.get("start_height", 50.0)
        end_height = road_to_split.get("end_height", 50.0)
        midpoint_height = self.interpolate_height(start_height, end_height, 0.5)

        # Remove the original road and replace it with two segments
        new_roads.remove(road_to_split)
        
        
        new_road1 = {
            "id": len(new_roads) + 1,
            "start": tuple(coords1),
            "end": midpoint,
            "width": road_to_split.get("width", 1.0),
            "road_type": road_to_split.get("road_type", "normal"),
            "start_height": start_height,
            "end_height": midpoint_height
        }
        new_road2 = {
            "id": len(new_roads) + 2,
            "start": midpoint,
            "end": tuple(coords2),
            "width": road_to_split.get("width", 1.0),
            "road_type": road_to_split.get("road_type", "normal"),
            "start_height": midpoint_height,
            "end_height": end_height
        }

        new_roads.extend([new_road1, new_road2])

        # Store the break junction separately
        break_junction = {
            "coordinates": midpoint,
            "height": midpoint_height
        }

        return break_junction, new_roads

    
    def process(self):
        """
        Process the building connections and road splitting
        
        Returns:
            tuple: (updated buildings, new road segments)
        """
        self.connect_buildings_to_roads()
        new_roads = self.split_roads_at_connections()
        
        return self.buildings, new_roads 