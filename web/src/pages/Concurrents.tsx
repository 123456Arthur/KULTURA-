import { ExternalLink } from 'lucide-react';
import { A_COMPLETER, dateLocale, nombre } from '../api';
import { Entete, Erreur, Vide, useDonnees } from '../ui';

type Concurrent = {
  id: string;
  nom: string;
  url: string | null;
  followers: number | null;
  notes: string | null;
  derniere_maj: string | null;
};

export default function Concurrents() {
  const { donnees, erreur } = useDonnees<Record<string, Concurrent[]>>('/competitors');
  const domaines = Object.entries(donnees ?? {});

  return (
    <>
      <Entete
        eyebrow="Veille concurrentielle"
        titre="Concurrents par domaine"
        sous="Les comptes suivis, rangés par domaine d’activité, avec leurs abonnés et leurs notes."
      />
      {erreur && <Erreur texte={erreur} />}
      {donnees && domaines.length === 0 && (
        <Vide titre="Aucun concurrent suivi pour le moment">
          Les concurrents apparaîtront ici, rangés par domaine, dès qu’ils sont ajoutés.
        </Vide>
      )}
      {domaines.map(([domaine, items]) => (
        <section className="section" key={domaine}>
          <div className="domaine-titre">
            <span className="point" />
            <h2 style={{ margin: 0 }}>{domaine}</h2>
            <span className="discret">{items.length} concurrent{items.length > 1 ? 's' : ''}</span>
          </div>
          <div className="grille">
            {items.map((c) => (
              <article className="carte" key={c.id}>
                <h3 style={{ margin: '0 0 6px', fontSize: '1.02rem' }}>{c.nom}</h3>
                <p className="discret">
                  Abonnés : {c.followers === null ? 'Donnée indisponible' : nombre(c.followers)}
                </p>
                <p className="discret" style={{ marginTop: 6 }}>
                  Mise à jour : {c.derniere_maj ? dateLocale(c.derniere_maj) : A_COMPLETER}
                </p>
                {c.notes && <p style={{ marginTop: 12, lineHeight: 1.5, color: 'var(--texte-2)' }}>{c.notes}</p>}
                {c.url && (
                  <a className="lien-discret" href={c.url} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', gap: 6, marginTop: 14 }}>
                    <ExternalLink size={15} /> Voir la page
                  </a>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
