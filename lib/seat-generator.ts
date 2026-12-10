export interface SeatSides {
    top: number
    right: number
    bottom: number
    left: number
}

export interface SeatPosition {
    seat_index: number
    relative_x: number
    relative_y: number
}

export function distributeSeatsEvenly(total: number, width: number, height: number): SeatSides {
    const weights = [width, height, width, height];
    const perimeter = weights.reduce((sum, weight) => sum + weight, 0);
    const exact = weights.map((weight) => total * weight / perimeter);
    const counts = exact.map(Math.floor);
    const remainder = total - counts.reduce((sum, count) => sum + count, 0);
    const order = [0, 1, 2, 3].sort((a, b) => (exact[b] - counts[b]) - (exact[a] - counts[a]));
    for (const side of order.slice(0, remainder)) counts[side]++;
    return { top: counts[0], right: counts[1], bottom: counts[2], left: counts[3] };
}

export function generateSeatPositions(
    shape: 'round' | 'rectangle' | 'square',
    seatCount: number,
    width: number,
    height: number,
    sides?: SeatSides
): SeatPosition[] {
    if (shape === 'round') {
        const radius = Math.max(width, height) / 2 + 32
        const centerX = width / 2
        const centerY = height / 2
        return Array.from({length: seatCount}, (_, i) => {
            const angle = (i / seatCount) * 2 * Math.PI - Math.PI / 2
            return {
                seat_index: i,
                relative_x: Math.round(centerX + Math.cos(angle) * radius),
                relative_y: Math.round(centerY + Math.sin(angle) * radius),
            }
        })
    }

    const {top: topCount, right: rightCount, bottom: bottomCount, left: leftCount} =
    sides ?? distributeSeatsEvenly(seatCount, width, height)

    const perimeter: SeatPosition[] = []
    let idx = 0
    const OFFSET = 24

    for (let i = 0; i < topCount; i++) {
        perimeter.push({
            seat_index: idx++,
            relative_x: Math.round(((i + 1) / (topCount + 1)) * width),
            relative_y: -OFFSET,
        })
    }
    for (let i = 0; i < rightCount; i++) {
        perimeter.push({
            seat_index: idx++,
            relative_x: width + OFFSET,
            relative_y: Math.round(((i + 1) / (rightCount + 1)) * height),
        })
    }
    for (let i = 0; i < bottomCount; i++) {
        perimeter.push({
            seat_index: idx++,
            relative_x: Math.round((1 - (i + 1) / (bottomCount + 1)) * width),
            relative_y: height + OFFSET,
        })
    }
    for (let i = 0; i < leftCount; i++) {
        perimeter.push({
            seat_index: idx++,
            relative_x: -OFFSET,
            relative_y: Math.round((1 - (i + 1) / (leftCount + 1)) * height),
        })
    }

    return perimeter
}