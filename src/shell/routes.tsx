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
import { BillsIcon, CalendarIcon, CycleIcon, SettingsIcon, SummaryIcon } from '../ui/icons';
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
