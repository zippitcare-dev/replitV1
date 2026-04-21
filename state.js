export const STATE = {
  user: null,
  users: [],
  settings: {
    packCategories: [],
    labelSheets: [],
    expenseCategories: [],
    lowLabelAlertPacks: 5,
  },
  batches: [],
  clients: [],
  sales: [],
  expenses: [],
  payments: [],
};

export function emit(name, data) {
  window.dispatchEvent(new CustomEvent(name, { detail: data }));
}
