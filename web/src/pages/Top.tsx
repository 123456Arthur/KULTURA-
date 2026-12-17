import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { A_COMPLETER, dateLocale, nombre, tauxEng } from '../api';
import { Chargement, Entete, Erreur, Vide, useDonnees } from '../ui';
import { FenetrePublication, type Publication } from '../Galerie';

export default function Top() {
  const classement = useDonnees<Publication[]>('/posts/top');
  const [ouverte, setOuverte] = useState<Publication | null>(null);
  const liste = classement.donnees;

  return (
    <>
      <Entete
        eyebrow="Classement"
        titre="Les publications qui ont le plus marché"
        sous="Classées par taux d’engagement. Chaque explication compare la publication à la moyenne de sa page."
      />
      {classement.erreur && <Erreur texte={classement.erreur} />}
      {!liste && !classement.erreur && <Chargement n={3} />}
      {liste && liste.length === 0 && (
        <Vide titre="Pas encore de classement">
          Le classement se remplit dès que des publications ont été mesurées 36 heures après leur publication.
        </Vide>
      )}
      {liste && liste.length > 0 && (
        <div className="classement">
          {liste.map((p, i) => (
            <article key={p.id} className="carte rang">
              <div className="numero">{i + 1}</div>
              <div className="vignette">
                {p.a_photo ? (
                  <img src={`/api/medias/posts/${p.id}`} alt="" loading="lazy" />
                ) : (
                  <div className="sans-image" style={{
                    width: '100%', height: '100%', display: 'grid', placeItems: 'center',
                    background: 'linear-gradient(135deg, #1d2a57, #0e3d47)', color: 'var(--texte-2)',
                  }}>
                    <ImageOff />
                  </div>
                )}
              </div>
              <div style={{ display: 'grid', gap: 8, minWidth: 0 }}>
                <div className="eyebrow" style={{ margin: 0 }}>{p.page_nom} · {p.format ?? A_COMPLETER}</div>
                <div className="discret">{dateLocale(p.published_at)}</div>
                <p style={{ lineHeight: 1.5 }}>{p.explication ?? 'Donnée indisponible'}</p>
                <div className="chiffres-duo">
                  <span>Engagement <strong>{p.engagement_rate == null ? 'Donnée indisponible' : tauxEng(p.engagement_rate)}</strong></span>
                  <span>Portée <strong>{p.reach == null ? 'Donnée indisponible' : nombre(p.reach)}</strong></span>
                  <span>J’aime <strong>{p.likes == null ? 'Donnée indisponible' : nombre(p.likes)}</strong></span>
                </div>
                <div>
                  <button type="button" className="secondaire" onClick={() => setOuverte(p)}>Voir la publication</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {ouverte && <FenetrePublication p={ouverte} fermer={() => setOuverte(null)} />}
    </>
  );
}
