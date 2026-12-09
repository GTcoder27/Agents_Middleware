import { SymbolViewProps } from 'expo-symbols';

export interface IntegratedApp {
  id: string;
  name: string;
  subtitle: string;
  route: '/apps/sastagpt' | '/apps/expense-tracker';
  iconName: SymbolViewProps['name'];
  iconBgColor: string;
  iconTintColor: string;
  badge?: string;
}

/**
 * Registry of all integrated apps displayed on the mobile launcher home screen.
 * To add a new app in the future, add an entry here and create its route under src/app/apps/.
 */
export const INTEGRATED_APPS: IntegratedApp[] = [
  {
    id: 'sastagpt',
    name: 'SastaGPT',
    subtitle: 'Multi-LLM Chat',
    route: '/apps/sastagpt',
    iconName: {
      ios: 'bubble.left.and.bubble.right.fill',
      android: 'chat',
      web: 'chat',
    },
    iconBgColor: '#3c87f7',
    iconTintColor: '#ffffff',
    badge: 'Chat',
  },
  {
    id: 'expense-tracker',
    name: 'Expenses',
    subtitle: 'AI Expense Tracker',
    route: '/apps/expense-tracker',
    iconName: {
      ios: 'indianrupeesign.circle.fill',
      android: 'account_balance_wallet',
      web: 'account_balance_wallet',
    },
    iconBgColor: '#10A37F',
    iconTintColor: '#ffffff',
    badge: 'Agent',
  },
];
