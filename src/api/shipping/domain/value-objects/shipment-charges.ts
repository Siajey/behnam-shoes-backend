export interface ShipmentCharges {
  freight: number
  packaging: number
  specialService: number
  sms: number
  barcodePrint: number
  tax: number
  discount: number
  total: number
  prePaid: number
  payInPlace: number
  paymentKind: string | null
}
