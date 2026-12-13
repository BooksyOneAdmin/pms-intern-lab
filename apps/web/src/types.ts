export type BookingStatus = "hold" | "confirmed" | "checked_in" | "checked_out" | "cancelled" | "no_show"

export interface Booking {
  id: string
  roomId: number | null
  roomNumber: string | null
  roomTypeCode: string
  roomTypeId: number
  guestName: string
  checkIn: string
  checkOut: string
  status: BookingStatus
  channelCode: string
  externalRef: string | null
  rateCents: number
  currency: string
  adults: number
  children: number
  notes: string | null
  holdExpiresAt: string | null
}

export interface RoomType {
  id: number
  code: string
  name: string
  capacity: number
  baseRateCents: number
}

export interface Room {
  id: number
  number: string
  floor: number
  status: string
  roomTypeId: number
  roomTypeCode: string
  roomTypeName: string
  capacity: number
}

export interface Meta {
  property: { id: number; name: string; code: string; timezone: string; currency: string } | null
  roomTypes: RoomType[]
  rooms: Room[]
}

export interface LogEntry {
  id: string
  at: string
  label: string
  status: number | "error"
  body: unknown
}
