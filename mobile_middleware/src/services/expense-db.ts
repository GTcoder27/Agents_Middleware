import * as SQLite from 'expo-sqlite';

import { LLMToolDefinition } from '@/services/llm-gateway';

export interface ExpenseItem {
  id: number;
  amount: number;
  description: string;
  category: string;
  date: string;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function initExpenseDb(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('expense_tracker.db');
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amount REAL NOT NULL,
      description TEXT,
      category TEXT DEFAULT 'General',
      date TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  return db;
}

function getExpenseDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = initExpenseDb();
  }
  return dbPromise;
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function addExpense(params: {
  amount: number;
  description: string;
  expense_date: string;
  category?: string;
}) {
  const db = await getExpenseDb();
  const category = params.category?.trim() || 'General';
  const result = await db.runAsync(
    'INSERT INTO expenses (amount, description, category, date) VALUES (?, ?, ?, ?)',
    [params.amount, params.description, category, params.expense_date]
  );
  return {
    status: 'success',
    id: result.lastInsertRowId,
    amount: params.amount,
    description: params.description,
    category,
    date: params.expense_date,
  };
}

export async function getExpenses(expenseDate: string): Promise<ExpenseItem[]> {
  const db = await getExpenseDb();
  return db.getAllAsync<ExpenseItem>(
    'SELECT id, amount, description, category, date FROM expenses WHERE date = ? ORDER BY id DESC',
    [expenseDate]
  );
}

export async function getExpensesByRange(
  startDate: string,
  endDate: string
): Promise<ExpenseItem[]> {
  const db = await getExpenseDb();
  return db.getAllAsync<ExpenseItem>(
    'SELECT id, amount, description, category, date FROM expenses WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC',
    [startDate, endDate]
  );
}

export async function getTotalExpense(expenseDate: string): Promise<{ date: string; total: number }> {
  const db = await getExpenseDb();
  const row = await db.getFirstAsync<{ total: number }>(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE date = ?',
    [expenseDate]
  );
  return { date: expenseDate, total: Number(row?.total ?? 0) };
}

export async function getTotalExpenseByRange(
  startDate: string,
  endDate: string
): Promise<{ start_date: string; end_date: string; total: number }> {
  const db = await getExpenseDb();
  const row = await db.getFirstAsync<{ total: number }>(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE date BETWEEN ? AND ?',
    [startDate, endDate]
  );
  return {
    start_date: startDate,
    end_date: endDate,
    total: Number(row?.total ?? 0),
  };
}

export async function deleteExpense(expenseId: number): Promise<{ status: string; id: number }> {
  const db = await getExpenseDb();
  const res = await db.runAsync('DELETE FROM expenses WHERE id = ?', [expenseId]);
  return { status: res.changes > 0 ? 'deleted' : 'not_found', id: expenseId };
}

export const EXPENSE_TOOL_DEFINITIONS: LLMToolDefinition[] = [
  {
    name: 'add_expense',
    description: 'Add a new expense to the local SQLite database.',
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Expense amount in Indian Rupees (e.g. 250.00).' },
        description: { type: 'string', description: 'Short description of the expense.' },
        expense_date: { type: 'string', description: 'Date in YYYY-MM-DD format.' },
        category: {
          type: 'string',
          description:
            'Category such as Food, Transport, Groceries, Shopping, Utilities, Entertainment, General.',
        },
      },
      required: ['amount', 'description', 'expense_date'],
    },
  },
  {
    name: 'get_expenses',
    description: 'Get all expenses for a specific date (YYYY-MM-DD).',
    parameters: {
      type: 'object',
      properties: {
        expense_date: { type: 'string', description: 'Date in YYYY-MM-DD format.' },
      },
      required: ['expense_date'],
    },
  },
  {
    name: 'get_expenses_by_range',
    description: 'Get all expenses between start_date and end_date inclusive (YYYY-MM-DD).',
    parameters: {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'Start date in YYYY-MM-DD format.' },
        end_date: { type: 'string', description: 'End date in YYYY-MM-DD format.' },
      },
      required: ['start_date', 'end_date'],
    },
  },
  {
    name: 'get_total_expense',
    description: 'Get total amount spent on a particular date (YYYY-MM-DD).',
    parameters: {
      type: 'object',
      properties: {
        expense_date: { type: 'string', description: 'Date in YYYY-MM-DD format.' },
      },
      required: ['expense_date'],
    },
  },
  {
    name: 'get_total_expense_by_range',
    description: 'Get total amount spent between start_date and end_date inclusive (YYYY-MM-DD).',
    parameters: {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'Start date in YYYY-MM-DD format.' },
        end_date: { type: 'string', description: 'End date in YYYY-MM-DD format.' },
      },
      required: ['start_date', 'end_date'],
    },
  },
  {
    name: 'delete_expense',
    description: 'Delete an expense by its numeric ID.',
    parameters: {
      type: 'object',
      properties: {
        expense_id: { type: 'number', description: 'Numeric ID of the expense to delete.' },
      },
      required: ['expense_id'],
    },
  },
];

export async function executeExpenseTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  switch (name) {
    case 'add_expense':
      return addExpense({
        amount: Number(args.amount),
        description: String(args.description ?? ''),
        expense_date: String(args.expense_date ?? getTodayIso()),
        category: args.category ? String(args.category) : 'General',
      });
    case 'get_expenses':
      return getExpenses(String(args.expense_date ?? getTodayIso()));
    case 'get_expenses_by_range':
      return getExpensesByRange(
        String(args.start_date ?? getTodayIso()),
        String(args.end_date ?? getTodayIso())
      );
    case 'get_total_expense':
      return getTotalExpense(String(args.expense_date ?? getTodayIso()));
    case 'get_total_expense_by_range':
      return getTotalExpenseByRange(
        String(args.start_date ?? getTodayIso()),
        String(args.end_date ?? getTodayIso())
      );
    case 'delete_expense':
      return deleteExpense(Number(args.expense_id));
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

export function buildExpenseSystemPrompt(): string {
  const today = getTodayIso();
  return `You are a helpful personal expense tracker assistant.
You have tools to add, query, summarize, or delete expenses in the user's local SQLite database.

Database table:
expenses(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  amount REAL NOT NULL,
  description TEXT,
  category TEXT,
  date TEXT (YYYY-MM-DD)
)

Guidelines:
1. Always infer dates relative to today's date: ${today}. Format all dates as YYYY-MM-DD.
2. When adding an expense, infer a short category (Food, Transport, Groceries, Shopping, Utilities, Entertainment, General) if not specified.
3. All amounts are in Indian Rupees (₹ / INR). Always display currency values in ₹ (e.g., ₹250.00).
4. After tools return results, give a clear, concise answer to the user.`;
}
