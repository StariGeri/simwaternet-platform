import { Home, Building2, Play, Users } from 'lucide-react';

export interface MenuItem {
  title: string;
  url: string;
  icon: React.ElementType;
  /** If set, only users with one of these roles see this item. */
  roles?: string[];
}

export const items: MenuItem[] = [
  {
    title: 'Dashboard',
    url: '/',
    icon: Home,
  },
  {
    // everyone sees the cities they may see; only admins and operators generate
    title: 'Cities',
    url: '/cities',
    icon: Building2,
  },
  {
    title: 'Simulation',
    url: '/simulation',
    icon: Play,
  },
  {
    title: 'Users',
    url: '/users',
    icon: Users,
    roles: ['admin'],
  },
];
