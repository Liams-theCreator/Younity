import { createContext, useContext } from 'react'

export const PresenceContext = createContext<{ entries: ReadonlyMap<string, boolean>; revision: string } | null>(null)
export const useStudentPresence = () => useContext(PresenceContext)
