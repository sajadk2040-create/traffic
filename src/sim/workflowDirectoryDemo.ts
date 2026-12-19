/** Fictional labels only, never an identity or organizational authority. */
export const demoUnits = [
  { id: 'region8', name: 'منطقه ۸ فرضی' },
  { id: 'executive', name: 'معاونت اجرایی فرضی' },
  { id: 'finance', name: 'معاونت مالی فرضی' },
  { id: 'management', name: 'مدیریت بالادست فرضی' },
] as const;
export const demoDirectory = [
  { id: 'r8-role1', unitId: 'region8', type: 'سمت فرضی', label: 'کارشناس ثبت', unit: 'منطقه ۸ فرضی' },
  { id: 'r8-role2', unitId: 'region8', type: 'سمت فرضی', label: 'شهردار منطقه', unit: 'منطقه ۸ فرضی' },
  { id: 'r8-person1', unitId: 'region8', type: 'شخص فرضی', label: 'کارمند نمونه الف', unit: 'کارشناس ثبت · منطقه ۸ فرضی' },
  { id: 'ex-role1', unitId: 'executive', type: 'سمت فرضی', label: 'کارشناس اجرایی', unit: 'معاونت اجرایی فرضی' },
  { id: 'ex-person1', unitId: 'executive', type: 'شخص فرضی', label: 'کارمند نمونه ب', unit: 'معاونت اجرایی فرضی' },
  { id: 'fi-role1', unitId: 'finance', type: 'سمت فرضی', label: 'کارشناس مالی', unit: 'معاونت مالی فرضی' },
  { id: 'fi-person1', unitId: 'finance', type: 'شخص فرضی', label: 'کارمند نمونه پ', unit: 'معاونت مالی فرضی' },
  { id: 'mg-role1', unitId: 'management', type: 'سمت فرضی', label: 'مدیر بالادست', unit: 'مدیریت بالادست فرضی' },
] as const;
export function searchDemoDirectory(unitId: string | null, kind: 'stage' | 'role' | 'person', query: string) {
  return demoDirectory.filter(p => (!unitId || p.unitId === unitId) && (kind === 'stage' || (kind === 'role' ? p.type === 'سمت فرضی' : p.type === 'شخص فرضی')) && `${p.label} ${p.unit}`.includes(query.trim()));
}
