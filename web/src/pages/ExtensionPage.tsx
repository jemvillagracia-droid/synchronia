import { useCallback, useEffect, useState } from 'react';
import { api, onDataChanged } from '../lib/api';
import { fmtNum } from '../lib/format';
import { Extension, type Overview } from './academic/AcademicPage';

/** Extension and Engagement: extension projects, community programs and trainings conducted, with narrative reports.
 *  Listed with Research in the sidebar. (The rest of the former Academic Workspace is hidden; its records are kept.) */
export function ExtensionPage() {
  const [o, setO] = useState<Overview | null>(null);
  const load = useCallback(() => { api.get<Overview>('/academic/overview').then(setO).catch(() => {}); }, []);
  useEffect(() => { load(); return onDataChanged(load); }, [load]);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="crumb"><span className="bar" /><span className="label">Research and Extension · Extension and Engagement</span></div>
          <h1 className="display">Extension and Engagement</h1>
          <div className="sub">Extension projects, community programs and trainings you conduct, with narrative reports drawn from them.</div>
        </div>
      </div>
      {o && (
        <div className="stat-row" style={{ marginBottom: 'var(--s-5)' }}>
          <div className="stat"><div className={`v ${o.extension.projects.length ? '' : 'zero'}`}>{o.extension.projects.length}</div><div className="k">Extension projects</div></div>
          <div className="stat"><div className={`v ${o.extension.participants ? '' : 'zero'}`}>{fmtNum(o.extension.participants)}</div><div className="k">Participants</div></div>
          <div className="stat"><div className={`v ${o.extension.hours ? '' : 'zero'}`}>{fmtNum(o.extension.hours)}</div><div className="k">Training hours</div></div>
        </div>
      )}
      {!o ? <div className="skeleton" style={{ height: 200 }} /> : <Extension o={o} />}
    </div>
  );
}
