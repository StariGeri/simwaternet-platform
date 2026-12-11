"use client"

import { useLayoutEffect, useEffect, useRef, useState } from 'react'
import { useIsDark } from '@/hooks/use-is-dark'
import { Building, Road } from '@/types/building'
import { useCityData } from '@/hooks/use-city-data'
import { isBuildingHit, screenToWorld, worldToCanvas } from '@/lib/helpers'
import { getBuildingTypeColor } from '@/lib/building-colors'

interface CitySystemProps {
    showWaterPipes: boolean
    showBuildings: boolean
    onBuildingClick: (building: Building) => void
    cityId?: number | null
}

export function CitySystem({
    showWaterPipes,
    showBuildings,
    onBuildingClick,
    cityId
}: Readonly<CitySystemProps>) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const minimapRef = useRef<HTMLCanvasElement>(null)
    const { cityData, bounds } = useCityData(cityId)

    const [hoveredBuilding, setHoveredBuilding] = useState<Building | null>(null)

    const [scale, setScale] = useState(1)
    const [offset, setOffset] = useState({ x: 0, y: 0 })

    const [isDragging, setIsDragging] = useState(false)
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 })

    // Theme-aware color functions
    const isDark = useIsDark()
    
    const getGridColor = () => isDark ? '#1F2937' : '#E0E0E0'
    const getRoadColor = (isHighway: boolean) => {
        if (isDark) {
            return isHighway ? '#3B82F6' : '#60A5FA'
        } else {
            return isHighway ? '#1565C0' : '#2196F3'
        }
    }
    const getBuildingStrokeColor = () => {
        if (isDark) {
            return  '#D1D5DB'
        } else {
            return  '#455A64'
        }
    }
    const getBuildingHoverColor = () => isDark ? '#f8f9fa' : '#ced4da'

    // Initialize the view to center the city when data is loaded
    useEffect(() => {
        if (!cityData || !canvasRef.current) return

        const canvas = canvasRef.current
        // Center the view on the city
        const newOffset = {
            x: canvas.width / 2,
            y: canvas.height / 2
        }
        setOffset(newOffset)
    }, [cityData])

    // --------------------------------------------------------
    // 1) FORCE the canvas's internal resolution to match CSS:
    // --------------------------------------------------------
    useLayoutEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return

        // Match the canvas' internal width/height to its displayed size:
        const rect = canvas.getBoundingClientRect()
        canvas.width = rect.width
        canvas.height = rect.height

        // Same for minimap if you want it to match its displayed size
        // or keep the fixed 200×150 if you prefer. We'll keep it as-is
        // for the minimap in this example:
        //
        // const mini = minimapRef.current
        // if (mini) {
        //   const miniRect = mini.getBoundingClientRect()
        //   mini.width = miniRect.width
        //   mini.height = miniRect.height
        // }
    }, [])

    // Helper: screen → world
   

    // -----------------------------
    // Mouse event handlers
    // -----------------------------
    useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return

        // On Wheel Zoom
        const handleWheel = (e: WheelEvent) => {
            e.preventDefault()
            const delta = e.deltaY
            const newScale = Math.max(0.5, Math.min(10, scale + (delta > 0 ? -0.1 : 0.1)))
            setScale(newScale)
        }

        // Start Drag
        const handleMouseDown = (e: MouseEvent) => {
            e.preventDefault()
            setIsDragging(true)

            const rect = canvas.getBoundingClientRect()
            const mouseX = e.clientX - rect.left
            const mouseY = e.clientY - rect.top

            // Store initial drag offset
            setDragStart({
                x: mouseX - offset.x,
                y: mouseY - offset.y
            })
        }

        // Drag Move
        const handleMouseMove = (e: MouseEvent) => {
            const rect = canvas.getBoundingClientRect()
            const mouseX = e.clientX - rect.left
            const mouseY = e.clientY - rect.top

            if (isDragging) {
                // Update offset so everything "moves under" the pointer
                setOffset({
                    x: mouseX - dragStart.x,
                    y: mouseY - dragStart.y
                })
            }

            // Hover detection
            if (cityData) {
                const [worldX, worldY] = screenToWorld(mouseX, mouseY, offset, scale)

                // Are we over a building? Use polygon detection for real map buildings
                const hovered = cityData.buildings.find((b) => 
                    isBuildingHit(b, worldX, worldY, false, scale)
                )

                setHoveredBuilding(hovered || null)
            }
        }

        // End Drag
        const handleMouseUp = () => {
            setIsDragging(false)
        }

        // Click => check building
        const handleClick = (e: MouseEvent) => {
            if (!cityData) return

            const rect = canvas.getBoundingClientRect()
            const mouseX = e.clientX - rect.left
            const mouseY = e.clientY - rect.top

            const [worldX, worldY] = screenToWorld(mouseX, mouseY, offset, scale)

            // Find building under click using polygon detection for real map buildings
            let clickedBuilding = cityData.buildings.find((b) =>
                isBuildingHit(b, worldX, worldY, true, scale)  // Use precise click detection
            )

            // Optional: if no building clicked, find closest
            if (!clickedBuilding) {
                // Reduce the max distance for finding closest building from 50 to 20
                const maxDistance = 20 / scale
                let closest: Building | null = null
                let minDist = maxDistance

                cityData.buildings.forEach((b) => {
                    const dist = Math.sqrt(
                        (worldX - b.center[0]) ** 2 +
                        (worldY - b.center[1]) ** 2
                    )
                    if (dist < minDist) {
                        minDist = dist
                        closest = b
                    }
                })

                if (closest) {
                    clickedBuilding = closest
                }
            }

            if (clickedBuilding) {
                onBuildingClick(clickedBuilding)
            }
        }

        canvas.addEventListener('wheel', handleWheel, { passive: false })
        canvas.addEventListener('mousedown', handleMouseDown)
        canvas.addEventListener('mousemove', handleMouseMove)
        canvas.addEventListener('mouseup', handleMouseUp)
        canvas.addEventListener('mouseleave', handleMouseUp)
        canvas.addEventListener('click', handleClick)

        return () => {
            canvas.removeEventListener('wheel', handleWheel)
            canvas.removeEventListener('mousedown', handleMouseDown)
            canvas.removeEventListener('mousemove', handleMouseMove)
            canvas.removeEventListener('mouseup', handleMouseUp)
            canvas.removeEventListener('mouseleave', handleMouseUp)
            canvas.removeEventListener('click', handleClick)
        }
    }, [cityData, scale, offset, isDragging, dragStart, hoveredBuilding, onBuildingClick])

    // Main render: the canvas shows the state of every render. Drawing reads
    // nearly everything in this component, so a list of what it depends on
    // would only fall behind it.
    useEffect(() => {
        renderCanvas()
    })

    const renderCanvas = () => {
        const canvas = canvasRef.current
        const mini = minimapRef.current
        if (!canvas || !mini || !cityData) return

        const ctx = canvas.getContext('2d')
        const miniCtx = mini.getContext('2d')
        if (!ctx || !miniCtx) return

        // Clear
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        miniCtx.clearRect(0, 0, mini.width, mini.height)

        // Draw grid
        ctx.strokeStyle = getGridColor()
        ctx.lineWidth = 1
        const gridSize = 50 * scale
        for (let x = offset.x % gridSize; x < canvas.width; x += gridSize) {
            ctx.beginPath()
            ctx.moveTo(x, 0)
            ctx.lineTo(x, canvas.height)
            ctx.stroke()
        }
        for (let y = offset.y % gridSize; y < canvas.height; y += gridSize) {
            ctx.beginPath()
            ctx.moveTo(0, y)
            ctx.lineTo(canvas.width, y)
            ctx.stroke()
        }

        // Calculate minimap center and scale
        const miniWidth = mini.width
        const miniHeight = mini.height
        const miniCenterX = miniWidth / 2
        const miniCenterY = miniHeight / 2

        // Calculate minimap scale based on city bounds
        let miniScale = 0.1
        if (bounds) {
            const cityWidth = bounds.maxX - bounds.minX
            const cityHeight = bounds.maxZ - bounds.minZ
            const scaleX = (miniWidth - 20) / cityWidth
            const scaleY = (miniHeight - 20) / cityHeight
            miniScale = Math.min(scaleX, scaleY) * 0.8 // 80% of available space
        }

        // Roads
        if (showWaterPipes) {
            cityData.roads.forEach((road) => {
                drawRoad(ctx, road, scale, offset.x, offset.y)
                drawRoad(miniCtx, road, miniScale, miniCenterX, miniCenterY, true)
            })
        }

        // Buildings
        if (showBuildings) {
            cityData.buildings.forEach((b) => {
                drawBuilding(ctx, b, scale, offset.x, offset.y)
                drawBuilding(miniCtx, b, miniScale, miniCenterX, miniCenterY, true)
            })
        }

        // Draw viewport indicator on minimap
        if (canvas && mini) {
            miniCtx.strokeStyle = 'rgba(255, 0, 0, 0.8)'
            miniCtx.lineWidth = 2

            // Calculate the visible area in world coordinates
            const topLeft = screenToWorld(0, 0, offset, scale)
            const bottomRight = screenToWorld(canvas.width, canvas.height, offset, scale)

            // Convert to minimap coordinates
            const miniTopLeftX = topLeft[0] * miniScale + miniCenterX
            const miniTopLeftY = topLeft[1] * miniScale + miniCenterY
            const miniBottomRightX = bottomRight[0] * miniScale + miniCenterX
            const miniBottomRightY = bottomRight[1] * miniScale + miniCenterY

            // Draw the viewport rectangle
            miniCtx.beginPath()
            miniCtx.rect(
                miniTopLeftX,
                miniTopLeftY,
                miniBottomRightX - miniTopLeftX,
                miniBottomRightY - miniTopLeftY
            )
            miniCtx.stroke()
        }
    }

    // Draw road
    const drawRoad = (
        ctx: CanvasRenderingContext2D,
        road: Road,
        s: number,
        ox: number,
        oy: number,
        isMinimap = false
    ) => {
        let startX, startY, endX, endY
        if (isMinimap) {
            startX = road.start[0] * s + ox
            startY = -road.start[1] * s + oy  // Flip Y coordinate for minimap
            endX = road.end[0] * s + ox
            endY = -road.end[1] * s + oy      // Flip Y coordinate for minimap
        } else {
            ;[startX, startY] = worldToCanvas(road.start[0], road.start[1], offset, scale)
                ;[endX, endY] = worldToCanvas(road.end[0], road.end[1], offset, scale)
        }
        ctx.beginPath()
        ctx.moveTo(startX, startY)
        ctx.lineTo(endX, endY)
        ctx.strokeStyle = getRoadColor(road.is_highway)
        if (isMinimap) {
            ctx.lineWidth = 1
        } else {
            ctx.lineWidth = road.is_highway ? 3 : 2
        }
        ctx.stroke()
    }

    // Draw building
    const drawBuilding = (
        ctx: CanvasRenderingContext2D,
        building: Building,
        s: number,
        ox: number,
        oy: number,
        isMinimap = false
    ) => {
        const isHovered = !isMinimap && building === hoveredBuilding
        
        // Use corners if available (real map buildings), otherwise fall back to rectangle
        if (building.corners && building.corners.length >= 4) {
            
            // Draw using the actual corner coordinates from backend
            ctx.beginPath()
            
            let firstCorner = true
            for (const corner of building.corners) {
                let cornerX, cornerY
                if (isMinimap) {
                    cornerX = corner[0] * s + ox
                    cornerY = -corner[1] * s + oy  // Flip Y coordinate for minimap
                } else {
                    ;[cornerX, cornerY] = worldToCanvas(corner[0], corner[1], offset, scale)
                }
                
                if (firstCorner) {
                    ctx.moveTo(cornerX, cornerY)
                    firstCorner = false
                } else {
                    ctx.lineTo(cornerX, cornerY)
                }
            }
            ctx.closePath()
            
            // Fill and stroke the polygon
            ctx.fillStyle = isHovered ? getBuildingHoverColor() : getBuildingColor(building.building_type)
            ctx.fill()
            ctx.strokeStyle = getBuildingStrokeColor()
            ctx.lineWidth = isMinimap ? 1 : 2
            ctx.stroke()
        } else {
            // Fallback to rotated rectangle for procedurally generated buildings
            let x, y
            if (isMinimap) {
                x = building.center[0] * s + ox
                y = -building.center[1] * s + oy  // Flip Y coordinate for minimap
            } else {
                ;[x, y] = worldToCanvas(building.center[0], building.center[1], offset, scale)
            }

            const width = building.width * (isMinimap ? s : scale)
            const height = building.height * (isMinimap ? s : scale)
            const angle = building.angle || 0

            ctx.save()
            ctx.translate(x, y)
            ctx.rotate((angle * Math.PI) / 180) // Convert degrees to radians
            
            ctx.beginPath()
            ctx.fillStyle = isHovered ? getBuildingHoverColor() : getBuildingColor(building.building_type)
            ctx.fillRect(-width / 2, -height / 2, width, height)
            ctx.strokeStyle = getBuildingStrokeColor()
            ctx.lineWidth = isMinimap ? 1 : 2
            ctx.strokeRect(-width / 2, -height / 2, width, height)
            
            ctx.restore()
        }
    }

    const getBuildingColor = (type: Building['building_type']) => {
        return getBuildingTypeColor(type, isDark);
    }

    return (
        <div className="relative w-full h-full">
            {/* Notice we do NOT set width/height here. We let CSS size it
                and the useLayoutEffect sets the internal resolution. */}
            <canvas
                ref={canvasRef}
                className="w-full h-full"
                style={{ cursor: hoveredBuilding ? 'pointer' : 'default' }}
            />
            {/* The minimap can keep its own fixed size */}
            <canvas
                ref={minimapRef}
                className="absolute bottom-4 right-4 border border-border bg-background"
                width={200}
                height={150}
            />
        </div>
    )
}
