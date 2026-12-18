/** Fixed synthetic snapshot. Dates and case IDs are fictional, not employee data. */
export const ARTICLE_SNAPSHOT = '۱۴۰۴/۰۲/۲۰';
export type DemoAssignment = { id: string; title: string; status: 'pending' | 'done'; late: boolean; due: string };
export const ARTICLE_ASSIGNMENTS: DemoAssignment[] = [
  { id: '۱', title: 'مقاله نمونه الف', status: 'pending', late: true, due: '۱۴۰۴/۰۲/۱۸' },
  { id: '۲', title: 'مقاله نمونه ب', status: 'pending', late: false, due: '۱۴۰۴/۰۲/۲۲' },
  { id: '۳', title: 'درخواست نمونه پ', status: 'pending', late: false, due: '۱۴۰۴/۰۲/۲۵' },
  { id: '۴', title: 'مقاله نمونه ت', status: 'done', late: false, due: '۱۴۰۴/۰۲/۱۶' },
];
export function summarizeArticleWork(items: DemoAssignment[]) {
  return { pending: items.filter(x => x.status === 'pending').length, late: items.filter(x => x.status === 'pending' && x.late).length, done: items.filter(x => x.status === 'done').length };
}
