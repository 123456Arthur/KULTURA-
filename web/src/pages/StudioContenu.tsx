// Studio de contenu : l’atelier de texte (repères et rédaction) et le studio visuel (composition d’image).
// Le choix se lit dans l’adresse (?vue=visuel) : on revient directement à un outil.
import { useSearchParams } from 'react-router-dom';
import { AtelierTextes } from '../atelier/AtelierTextes';
import Studio from './Studio';

export default function StudioContenu({ role = 'lecteur' }: { role?: string }) {
  const [params, setParams] = useSearchParams();
  const visuel = params.get('vue') === 'visuel';

  return (
    <>
      <div className="segments" role="group" aria-label="Choisir l’outil">
        <button type="button" className="segment" aria-pressed={!visuel} onClick={() => setParams({}, { replace: true })}>
          Atelier de texte
        </button>
        <button
          type="button"
          className="segment"
          aria-pressed={visuel}
          onClick={() => setParams({ vue: 'visuel' }, { replace: true })}
        >
          Studio visuel
        </button>
      </div>
      {visuel ? <Studio /> : <AtelierTextes role={role} />}
    </>
  );
}
