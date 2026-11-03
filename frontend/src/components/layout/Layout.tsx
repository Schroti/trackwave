import type { PropsWithChildren } from 'react'
import { MobileTabBar, Navbar } from './Navbar'

export function Layout({ children }: PropsWithChildren) {
  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl px-4 pt-6 pb-28 sm:px-6 sm:pt-10 md:pb-16">{children}</main>
      <MobileTabBar />
    </div>
  )
}
