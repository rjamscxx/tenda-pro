'use client'

import { createContext, useContext } from 'react'

// The signed-in person's role, for hiding owner-only buttons. This is only
// about what shows: every owner-only action also refuses staff on the server.
const RoleContext = createContext<'owner' | 'staff'>('owner')

export function RoleProvider({ role, children }: { role: 'owner' | 'staff'; children: React.ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>
}

export function useIsOwner(): boolean {
  return useContext(RoleContext) === 'owner'
}

/** Renders its children for the owner only. */
export function OwnerOnly({ children }: { children: React.ReactNode }) {
  return useIsOwner() ? <>{children}</> : null
}
