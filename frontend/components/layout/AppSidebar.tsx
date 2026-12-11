"use client"

import * as React from "react"
import { Droplet, LogOut } from "lucide-react"
import { usePathname } from "next/navigation"

import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
} from "@/components/ui/sidebar"
import { ModeToggle } from "@/components/ui/mode-toggle"
import { items, MenuItem } from "@/data"
import { useAuthStore } from "@/stores/auth-store"
import { logoutAction } from "@/server/auth"
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/components/ui/tooltip"
import { useQueryClient } from "@tanstack/react-query"
import { isGeneration, isSimulation, useJobStore } from "@/stores/job-store"

export function AppSidebar() {
    const pathname = usePathname()
    const { user, clearUser } = useAuthStore()
    const queryClient = useQueryClient()
    // what the user started and is still running is marked on the way to it, from every page
    const jobs = useJobStore((state) => state.jobs)
    const generating = jobs.filter(isGeneration).length
    const simulating = jobs.filter(isSimulation).length
    const runningUnder = (url: string) => {
        if (url === "/cities" && generating > 0) {
            return generating === 1 ? "a city is being generated" : `${generating} cities are being generated`
        }
        if (url === "/simulation" && simulating > 0) {
            return simulating === 1 ? "a simulation is running" : `${simulating} simulations are running`
        }
        return null
    }

    const handleLogout = async () => {
        clearUser()
        queryClient.clear()
        await logoutAction()
    }

    const visibleItems = items.filter((item: MenuItem) =>
        !item.roles || (user && item.roles.includes(user.role))
    )

    // The sidebar is always the icon-only rail
    return (
        <Sidebar
            collapsible="none"
            className="!w-[calc(var(--sidebar-width-icon)_+_1px)] border-r"
        >
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton size="lg" asChild className="md:h-8 md:p-0">
                            <a href="/">
                                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                                    <Droplet className="size-4" />
                                </div>
                                <div className="grid flex-1 text-left text-sm leading-tight">
                                    <span className="truncate font-semibold">Water System</span>
                                    <span className="truncate text-xs">Simulation</span>
                                </div>
                            </a>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>
            <SidebarContent>
                <SidebarGroup>
                    <SidebarGroupContent className="px-1.5 md:px-0">
                        <SidebarMenu>
                            {visibleItems.map((item) => {
                                const running = runningUnder(item.url)
                                const busy = running !== null
                                const label = busy ? `${item.title}: ${running}` : item.title
                                return (
                                <SidebarMenuItem key={item.title}>
                                    <SidebarMenuButton
                                        tooltip={{
                                            children: label,
                                            hidden: false,
                                        }}
                                        asChild
                                        isActive={pathname === item.url}
                                        className="px-2.5 md:px-2"
                                    >
                                        <a href={item.url} className="relative">
                                            <item.icon />
                                            <span className="sr-only">{label}</span>
                                            {busy && (
                                                <span
                                                    aria-hidden="true"
                                                    className="absolute right-1 top-1 h-2 w-2 rounded-full bg-blue-500 ring-2 ring-sidebar motion-safe:animate-pulse"
                                                />
                                            )}
                                        </a>
                                    </SidebarMenuButton>
                                </SidebarMenuItem>
                                )
                            })}
                        </SidebarMenu>
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>
            <SidebarFooter>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <SidebarMenuButton
                                    onClick={handleLogout}
                                    className="px-2.5 md:px-2"
                                >
                                    <LogOut className="size-4" />
                                    <span className="sr-only">Logout</span>
                                </SidebarMenuButton>
                            </TooltipTrigger>
                            <TooltipContent side="right">
                                {user ? `${user.email} - Logout` : "Logout"}
                            </TooltipContent>
                        </Tooltip>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                        <div className="flex justify-center p-2">
                            <ModeToggle />
                        </div>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarFooter>
        </Sidebar>
    )
}
