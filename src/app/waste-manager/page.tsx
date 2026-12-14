import { redirect } from 'next/navigation';
import { WASTE_MANAGER_ROUTES } from '@/lib/constants/routes';

export default function WasteManagerIndex() {
  redirect(WASTE_MANAGER_ROUTES.dashboard);
}
