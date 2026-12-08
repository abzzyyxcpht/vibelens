import { useEffect, useState } from 'react';
import { db } from '../lib/supabase';

interface UserRow {
  id: string;
  email: string;
  plan: string;
}

export function UserTable() {
  const [rows, setRows] = useState<UserRow[]>([]);

  useEffect(() => {
    db.from('users')
      .select('id,email,plan')
      .then(({ data }) => setRows((data as UserRow[]) ?? []));
  }, []);

  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>邮箱</th>
          <th>套餐</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td>{row.email}</td>
            <td>{row.plan}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
