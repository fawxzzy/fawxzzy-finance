// The route table. A screen is one component; replace a placeholder's file and its tab is live.
import type { ComponentType, ReactNode } from 'react';
import { AccountsScreen } from '../screens/AccountsScreen';
import { BillsScreen } from '../screens/BillsScreen';
import { CalendarScreen } from '../screens/CalendarScreen';
import { CycleScreen } from '../screens/CycleScreen';
import { EditScreen } from '../screens/EditScreen';
import { SetAsidesScreen } from '../screens/SetAsidesScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { SpendingScreen } from '../screens/SpendingScreen';
import { SummaryScreen } from '../screens/SummaryScreen';
import { AccountsIcon, BillsIcon, CalendarIcon, CycleIcon, SetAsideIcon, SettingsIcon, SpendingIcon, SummaryIcon } from '../ui/icons';
import { matchPath } from './router';

export interface AppRoute {
  /** Path pattern; `:id` style segments are params. */
  path: string;
  title: string;
  Screen: ComponentType;
  /** The bottom-nav tab this route belongs to. */
  tab: string;
}

export interface NavTab {
  path: string;
  label: string;
  icon: ReactNode;
}

export const NAV_TABS: readonly NavTab[] = [
  { path: '/', label: 'Cycle', icon: <CycleIcon /> },
  { path: '/calendar', label: 'Calendar', icon: <CalendarIcon /> },
  { path: '/summary', label: 'Summary', icon: <SummaryIcon /> },
  { path: '/bills', label: 'Bills', icon: <BillsIcon /> },
  { path: '/settings', label: 'Settings', icon: <SettingsIcon /> },
];

/** Rows of the header drop-down menu (nav variant `menu`). Every screen is one tap away; the hairline sits above Settings. */
export interface MenuItem extends NavTab {
  /** Draw the hairline separator above this row. */
  sepBefore?: boolean;
}

export const MENU_ITEMS: readonly MenuItem[] = [
  { path: '/', label: 'Cycle', icon: <CycleIcon /> },
  { path: '/calendar', label: 'Calendar', icon: <CalendarIcon /> },
  { path: '/summary', label: 'Summary', icon: <SummaryIcon /> },
  { path: '/bills', label: 'Bills', icon: <BillsIcon /> },
  { path: '/spending', label: 'Spending', icon: <SpendingIcon /> },
  { path: '/accounts', label: 'Accounts', icon: <AccountsIcon /> },
  { path: '/setasides', label: 'Set-asides', icon: <SetAsideIcon /> },
  { path: '/settings', label: 'Settings', icon: <SettingsIcon />, sepBefore: true },
];

/** The menu row that is the current page: the route itself when it has a row, else its section. */
export function currentMenuPath(route: AppRoute | null): string | null {
  if (!route) return null;
  if (MENU_ITEMS.some((item) => item.path === route.path)) return route.path;
  return route.tab;
}

export const ROUTES: readonly AppRoute[] = [
  { path: '/', title: 'Cycle', Screen: CycleScreen, tab: '/' },
  { path: '/calendar', title: 'Calendar', Screen: CalendarScreen, tab: '/calendar' },
  { path: '/summary', title: 'Summary', Screen: SummaryScreen, tab: '/summary' },
  { path: '/bills', title: 'Bills', Screen: BillsScreen, tab: '/bills' },
  { path: '/bills/new', title: 'Add new', Screen: EditScreen, tab: '/bills' },
  { path: '/bills/:id', title: 'Edit', Screen: EditScreen, tab: '/bills' },
  { path: '/spending', title: 'Everyday spending', Screen: SpendingScreen, tab: '/' },
  { path: '/settings', title: 'Settings', Screen: SettingsScreen, tab: '/settings' },
  { path: '/accounts', title: 'Accounts', Screen: AccountsScreen, tab: '/settings' },
  { path: '/setasides', title: 'Set-asides', Screen: SetAsidesScreen, tab: '/settings' },
];

/** First matching route; static paths are listed before their `:param` siblings. */
export function findRoute(path: string): AppRoute | null {
  return ROUTES.find((route) => matchPath(route.path, path) !== null) ?? null;
}
