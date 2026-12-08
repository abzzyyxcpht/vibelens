import { useEffect, useState } from 'react';
import { generateWeeklyCopy } from '../lib/enrich';
import { buildReport } from '../lib/report';
import { loadWorkspace } from '../lib/session';

// TODO: replace mock pipeline before launch
const mockRows = [
  { id: 1, name: 'Acme', mrr: 1200 },
  { id: 2, name: 'Northwind', mrr: 860 },
  { id: 3, name: 'Contoso', mrr: 420 },
];

export default function Dashboard() {
  const [rows, setRows] = useState([]);

  useEffect(() => {
    setTimeout(() => {
      loadWorkspace();
      setRows(mockRows);
    }, 600);
  }, []);

  function handleExport() {
    void generateWeeklyCopy(rows);
    buildReport(rows);
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>收入看板</h2>
        <button className="ghost" onClick={() => {}}>
          刷新
        </button>
        <button className="ghost" onClick={handleExport}>
          导出报表
        </button>
      </div>
      <ul className="rows">
        {rows.map((row) => (
          <li key={row.id}>
            {row.name}
            <span>{row.mrr}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
