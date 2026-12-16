import * as db from '#server/db';
import * as sheet from '#server/sheet';
import * as monthUtils from '#shared/months';

import { fundUnderfunded, setBudget, setGoal } from './actions';
import { createAllBudgets, getUnderfundedAmount } from './base';

beforeEach(() => {
  return global.emptyDatabase()();
});

describe('getUnderfundedAmount', () => {
  it('is 0 without a goal', () => {
    expect(getUnderfundedAmount(null, null, 0, 0)).toBe(0);
  });

  it('compares a template goal with the budgeted amount', () => {
    expect(getUnderfundedAmount(30000, 0, 10000, 50000)).toBe(20000);
  });

  it('compares a long-term goal with the balance', () => {
    expect(getUnderfundedAmount(100000, 1, 90000, 40000)).toBe(60000);
  });

  it('does not count an overfunded category against the total', () => {
    expect(getUnderfundedAmount(5000, 0, 8000, 0)).toBe(0);
  });

  it('treats a missing amount as nothing', () => {
    expect(getUnderfundedAmount(5000, null, null, null)).toBe(5000);
  });
});

describe.each(['envelope', 'tracking'] as const)(
  'Underfunded total (%s)',
  budgetType => {
    const month = monthUtils.currentMonth();
    const sheetName = monthUtils.sheetForMonth(month);

    function total() {
      return sheet.getCellValue(sheetName, 'total-underfunded');
    }

    async function setTarget(category: string, goal: number, budget = 0) {
      await setBudget({ category, month, amount: budget });
      await setGoal({ category, month, goal, long_goal: 0 });
      await sheet.waitOnSpreadsheet();
    }

    beforeEach(async () => {
      await db.insertCategoryGroup({
        id: 'income',
        name: 'Income',
        is_income: 1,
      });
      await db.insertCategory({
        id: 'salary',
        name: 'Salary',
        cat_group: 'income',
        is_income: 1,
      });
      await db.insertCategoryGroup({ id: 'bills', name: 'Bills' });
      await db.insertCategoryGroup({ id: 'savings', name: 'Savings' });
      await db.insertCategory({ id: 'rent', name: 'Rent', cat_group: 'bills' });
      await db.insertCategory({
        id: 'phone',
        name: 'Phone',
        cat_group: 'bills',
      });
      await db.insertCategory({
        id: 'trip',
        name: 'Trip',
        cat_group: 'savings',
      });
      db.runQuery(
        "INSERT INTO preferences (id, value) VALUES ('budgetType', ?)",
        [budgetType],
      );
      await sheet.loadSpreadsheet(db);
      sheet.get().meta().budgetType = budgetType;
      await createAllBudgets();
      await sheet.waitOnSpreadsheet();
    });

    it('is 0 when no category has a goal', () => {
      expect(total()).toBe(0);
    });

    it('adds up what each category still needs', async () => {
      await setTarget('rent', 100000, 40000);
      await setTarget('phone', 5000, 8000);
      expect(sheet.getCellValue(sheetName, 'underfunded-rent')).toBe(60000);
      expect(sheet.getCellValue(sheetName, 'underfunded-phone')).toBe(0);
      expect(sheet.getCellValue(sheetName, 'group-underfunded-bills')).toBe(
        60000,
      );
      expect(total()).toBe(60000);

      await setBudget({ category: 'rent', month, amount: 100000 });
      await sheet.waitOnSpreadsheet();
      expect(total()).toBe(0);
    });

    it('measures a long-term goal against the balance', async () => {
      await setBudget({ category: 'trip', month, amount: 30000 });
      await setGoal({ category: 'trip', month, goal: 100000, long_goal: 1 });
      await sheet.waitOnSpreadsheet();
      expect(total()).toBe(70000);
    });

    it('leaves out hidden categories and groups', async () => {
      await setTarget('rent', 100000);
      await setTarget('trip', 20000);
      expect(total()).toBe(120000);

      await db.update('categories', { id: 'rent', hidden: 1 });
      await sheet.waitOnSpreadsheet();
      expect(total()).toBe(20000);

      await db.update('categories', { id: 'rent', hidden: 0 });
      await sheet.waitOnSpreadsheet();
      expect(total()).toBe(120000);

      await db.update('category_groups', { id: 'savings', hidden: 1 });
      await sheet.waitOnSpreadsheet();
      expect(total()).toBe(100000);

      await db.update('category_groups', { id: 'savings', hidden: 0 });
      await sheet.waitOnSpreadsheet();
      expect(total()).toBe(120000);
    });

    it('follows a category moved to another group', async () => {
      await setTarget('rent', 100000);
      await db.moveCategory('rent', 'savings');
      await sheet.waitOnSpreadsheet();

      expect(sheet.getCellValue(sheetName, 'group-underfunded-bills')).toBe(0);
      expect(sheet.getCellValue(sheetName, 'group-underfunded-savings')).toBe(
        100000,
      );
      expect(total()).toBe(100000);
    });

    it('drops a deleted category', async () => {
      await setTarget('rent', 100000);
      await setTarget('phone', 5000);
      await db.deleteCategory({ id: 'rent' });
      await sheet.waitOnSpreadsheet();
      expect(total()).toBe(5000);
    });

    it('funds exactly what each category is short', async () => {
      await setTarget('rent', 100000, 40000);
      await setTarget('phone', 5000, 8000);
      await setBudget({ category: 'trip', month, amount: 30000 });
      await setGoal({ category: 'trip', month, goal: 100000, long_goal: 1 });
      await sheet.waitOnSpreadsheet();

      await fundUnderfunded({ month });
      await sheet.waitOnSpreadsheet();

      expect(sheet.getCellValue(sheetName, 'budget-rent')).toBe(100000);
      // Overfunded categories keep what they have
      expect(sheet.getCellValue(sheetName, 'budget-phone')).toBe(8000);
      expect(sheet.getCellValue(sheetName, 'budget-trip')).toBe(100000);
      expect(total()).toBe(0);
    });

    it('does not fund hidden categories', async () => {
      await setTarget('rent', 100000);
      await db.update('categories', { id: 'rent', hidden: 1 });
      await sheet.waitOnSpreadsheet();

      await fundUnderfunded({ month });
      await sheet.waitOnSpreadsheet();
      expect(sheet.getCellValue(sheetName, 'budget-rent')).toBe(0);
    });

    it('counts categories and groups added later', async () => {
      await db.insertCategoryGroup({ id: 'fun', name: 'Fun' });
      await db.insertCategory({ id: 'games', name: 'Games', cat_group: 'fun' });
      await sheet.waitOnSpreadsheet();

      await setTarget('games', 4000, 1000);
      expect(total()).toBe(3000);
    });
  },
);
