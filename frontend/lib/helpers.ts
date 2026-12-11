import { Building } from "@/types/building"

 // Here, screenX/screenY are *canvas* coordinates (0 at top-left of canvas).
 export const screenToWorld = (screenX: number, screenY: number, offset: { x: number, y: number }, scale: number): [number, number] => {
    // Remove the offset and scale in "world" space
    const worldX = (screenX - offset.x) / scale
    const worldY = -(screenY - offset.y) / scale  // Flip Y coordinate to match 3D view
    return [worldX, worldY]
}

// Helper: world → canvas
export const worldToCanvas = (worldX: number, worldY: number, offset: { x: number, y: number }, scale: number): [number, number] => {
    const canvasX = worldX * scale + offset.x
    const canvasY = -worldY * scale + offset.y  // Flip Y coordinate to match 3D view
    return [canvasX, canvasY]
}


// Helper: check if point is inside polygon using ray casting
const isPointInPolygon = (x: number, y: number, polygon: [number, number][]): boolean => {
    let inside = false
    let j = polygon.length - 1
    
    for (let i = 0; i < polygon.length; i++) {
        const xi = polygon[i][0]
        const yi = polygon[i][1]
        const xj = polygon[j][0]  
        const yj = polygon[j][1]
        
        if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
            inside = !inside
        }
        j = i
    }
    
    return inside
}

// Helper: check if building contains point (handles both polygon and rectangle)
export const isBuildingHit = (building: Building, worldX: number, worldY: number, preciseClick = false, scale: number): boolean => {
    if (building.corners && building.corners.length >= 4) {
        // Use precise polygon hit testing for real map buildings
        return isPointInPolygon(worldX, worldY, building.corners)
    } else {
        // Use rectangle hit testing for procedural buildings
        const bx = building.center[0]
        const by = building.center[1]
        const halfW = building.width / 2
        const halfH = building.height / 2
        // Use smaller margin for precise clicks
        const margin = (preciseClick ? 3 : 10) / scale

        return (
            worldX >= bx - halfW - margin &&
            worldX <= bx + halfW + margin &&
            worldY >= by - halfH - margin &&
            worldY <= by + halfH + margin
        )
    }
}