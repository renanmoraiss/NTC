import { redirect } from 'next/navigation';
// A URL não contém material institucional e não deve aparecer como página de teste.
export default function TestRedirect() {
  redirect('/');
}
