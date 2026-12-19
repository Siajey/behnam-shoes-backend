export const DEFAULT_SHOP_CURRENCY = 'IRT'
export const RIAL_PER_TOMAN = 10

export const rialToToman = (rial: number): number => Math.round(rial / RIAL_PER_TOMAN)
export const tomanToRial = (toman: number): number => toman * RIAL_PER_TOMAN
