// Tableau de bord expert d'une page : objectif, analyse automatique, courbes, formats, créneaux,
// publications les plus fortes, qualité des données et ajout de photos par capture.
// Toutes les valeurs viennent de l'API ; ce qui manque s'affiche « Donnée indisponible » ou « À compléter ».
import { Fragment, useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CheckCircle2, ExternalLink, Info, Upload, Zap } from 'lucide-react';
import { A_COMPLETER, INDISPONIBLE, TZ, api, dateLocale, nombre, pourcentage } from '../api';
import { ImagePublication, sourceImage, type Publication } from '../Galerie';
import { Erreur, Statut, Vide, palette, useDonnees } from '../ui';
import { versJpeg } from '../photos';
import './expert.css';
import { Parcours } from './Parcours';

type PubExpert = {
  id: string; publieeAt: string; jour: string; heure: number; jourSemaine: number; format: string | null;
  texte: string; lien: string | null; reactions: number | null; commentaires: number | null; partages: number | null;
  impressions: number | null; vues: number | null; aPhoto: boolean; imageUrl?: string | null;
};

type Objectif = {
  actuel: number | null; cible: number | null; dateCible: string | null; aujourdHui: string;
  restant: number | null; progression: number | null; joursRestants: number | null;
  rythmeRequis: number | null; rythmeObserve: number | null; rythmeHorsPic: number | null; seuilPercee: number;
  dateAtteinteObservee: string | null; dateAtteinteHorsPic: string | null; enRetard: boolean | null;
  /** Définition unique du rythme (serveur, rythme.ts), la même que Cap 2027 et le tableau de bord. */
  verdict?: 'atteint' | 'en_avance' | 'dans_le_rythme' | 'a_accelerer' | 'en_retard' | 'a_completer'; projection?: number | null;
  requisParMois?: number | null; observeParMois?: number | null; rythmeTenu?: number | null;
  dateAtteinteRythme?: string | null; objectifSemaine?: number | null;
};

type Insight = { niveau: 'succes' | 'attention' | 'alerte' | 'percee' | 'info'; titre: string; detail: string; action?: string };

type Expert = {
  page: { nom: string; code: string; cible: number; dateCible: string | null };
  objectif: Objectif;
  percees: { jour: string; gain: number; meilleure: { publication: PubExpert; score: number | null } | null; publicationsCeJour: number }[];
  formats: { format: string; publications: number; scoreMoyen: number | null; scoreMedian: number | null; partagesMoyen: number | null; impressionsMoyen: number | null }[];
  creneaux: {
    heatmap: { jour: string; heure: number; publications: number; scoreMoyen: number | null }[][];
    meilleurs: { jour: string; heure: number; publications: number; scoreMoyen: number | null }[];
  };
  series: {
    publicationsParJour: { jour: string; publications: number; scoreTotal: number }[];
    abonnes: { jour: string; abonnes: number }[];
    seuilPercee: number;
  };
  top: { rang: number; publication: PubExpert; score: number; raisons: string[] }[];
  insights: Insight[];
  qualite: { publications: number; avecPhoto: number; partagesConnus: number; impressionsConnues: number; videos: number; videosAvecVues: number };
};

const etiquette = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', timeZone: TZ });
const dateLongue = (iso: string | null) =>
  iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }) : A_COMPLETER;
const rythme = (v: number | null) => (v === null ? A_COMPLETER : `${v > 0 ? '+' : v < 0 ? '−' : ''}${nombre(Math.round(Math.abs(v)))} / mois`);
const decimal = (v: number | null) => (v === null ? INDISPONIBLE : v.toFixed(1).replace('.', ','));

const ICONES: Record<Insight['niveau'], ReactNode> = {
  succes: <CheckCircle2 />,
  attention: <AlertTriangle />,
  alerte: <AlertTriangle />,
  percee: <Zap />,
  info: <Info />,
};

export default function PanneauExpert({ code, role, publications, onPhotoAjoutee }: {
  code: string; role: string; publications: Publication[]; onPhotoAjoutee: () => void;
}) {
  const [periode, setPeriode] = useState<'tout' | '90' | '30'>('tout');
  const expert = useDonnees<Expert>(`/pages/${encodeURIComponent(code)}/expert${periode === 'tout' ? '' : `?jours=${periode}`}`);
  const peutAjouter = role === 'editeur' || role === 'administrateur';

  const actualiserTout = () => {
    expert.recharger();
    onPhotoAjoutee();
  };

  return (
    <section className="expert" aria-label="Tableau de bord expert">
      <div className="expert-entete">
        <div>
          <div className="eyebrow">Tableau de bord expert</div>
          <h2>Objectif, analyse et plan d’action</h2>
        </div>
        <div className="filtres" role="group" aria-label="Période des publications">
          {(['tout', '90', '30'] as const).map((p) => (
            <button key={p} type="button" className={`chip${periode === p ? ' actif' : ''}`} onClick={() => setPeriode(p)}>
              {p === 'tout' ? 'Tout' : `${p} jours`}
            </button>
          ))}
        </div>
        {expert.donnees && <Parcours objectif={expert.donnees.objectif} />}
      </div>

      {expert.erreur && <Erreur texte={expert.erreur} />}
      {!expert.donnees ? (
        <div className="squelette expert-chargement" />
      ) : (
        <>
          <CarteObjectif x={expert.donnees} />
          <Analyste insights={expert.donnees.insights} />
          <Courbes x={expert.donnees} />
          <div className="duo">
            <Formats x={expert.donnees} />
            <Creneaux x={expert.donnees} />
          </div>
          <section className="section">
            <div className="section-entete">
              <h2>Publications les plus fortes</h2>
              <span className="discret">Classées par réactions et commentaires</span>
            </div>
            <Top x={expert.donnees} />
          </section>
          <div className="duo">
            <Qualite q={expert.donnees.qualite} />
            <AjoutCapture publications={publications} peutAjouter={peutAjouter} onAjoutee={actualiserTout} />
          </div>
        </>
      )}
    </section>
  );
}

function Stat({ libelle, valeur, court = false }: { libelle: string; valeur: string; court?: boolean }) {
  const indisponible = valeur === INDISPONIBLE || valeur === A_COMPLETER;
  return (
    <div className="stat">
      <div className="libelle">{libelle}</div>
      <div className={`valeur${court ? ' court' : ''}${indisponible ? ' indisponible' : ''}`}>{valeur}</div>
    </div>
  );
}

function CarteObjectif({ x }: { x: Expert }) {
  const o = x.objectif;
  const p = o.progression ?? 0;
  const circonference = 2 * Math.PI * 54;
  // Même verdict et mêmes chiffres que Cap 2027 : abonnés nets par mois, requis contre gagnés ces 30 derniers jours.
  const statut = o.verdict ?? (o.enRetard === null ? 'a_completer' : o.enRetard ? 'en_retard' : 'dans_le_rythme');
  const lignes: [string, number | null, string][] = [
    ['Rythme requis', o.requisParMois ?? null, 'abonnés nets par mois, le même nombre chaque mois jusqu’à l’échéance'],
    ['Rythme des 30 derniers jours', o.observeParMois ?? null, `abonnés nets par mois, percées comprises${o.rythmeTenu !== undefined && o.rythmeTenu !== null ? ` : ${Math.round(o.rythmeTenu * 100)} % du rythme requis` : ''}`],
  ];
  const maxRythme = Math.max(1, ...lignes.map((l) => Math.abs(l[1] ?? 0)));

  return (
    <div className="carte expert-objectif" style={palette(x.page.code)}>
      <div className="anneau-zone">
        <svg viewBox="0 0 120 120" className="anneau" role="img"
          aria-label={`Progression vers la cible : ${o.progression === null ? A_COMPLETER : pourcentage(o.progression)}`}>
          <circle cx="60" cy="60" r="54" className="anneau-fond" />
          <circle cx="60" cy="60" r="54" className="anneau-arc"
            strokeDasharray={circonference} strokeDashoffset={circonference * (1 - p / 100)} />
        </svg>
        <div className="anneau-texte">
          <strong>{o.progression === null ? A_COMPLETER : pourcentage(o.progression)}</strong>
          <span>vers la cible</span>
        </div>
      </div>

      <div className="expert-objectif-corps">
        <div className="expert-badges"><Statut valeur={statut} /></div>
        <div className="expert-chiffres">
          <Stat libelle="Abonnés" valeur={nombre(o.actuel)} />
          <Stat libelle="Restant" valeur={o.restant === null ? A_COMPLETER : nombre(o.restant)} />
          <Stat libelle="Jours restants" valeur={o.joursRestants === null ? A_COMPLETER : nombre(o.joursRestants)} />
          <Stat libelle="Échéance" valeur={dateLongue(o.dateCible)} court />
        </div>
        <p className="discret">
          Cible atteinte au rythme des 30 derniers jours :{' '}
          <strong>
            {o.restant === 0 ? 'objectif atteint' : o.dateAtteinteRythme ? dateLongue(o.dateAtteinteRythme) : 'non mesurable pour l’instant'}
          </strong>
          {o.objectifSemaine !== undefined && o.objectifSemaine !== null && o.restant !== 0 ? <> · objectif de la semaine : <strong>+{nombre(o.objectifSemaine)}</strong></> : null}
        </p>
        <div className="rythmes">
          {lignes.map(([libelle, valeur, aide]) => (
            <div key={libelle} className="rythme">
              <div className="rythme-entete"><span>{libelle}</span><strong>{rythme(valeur)}</strong></div>
              <div className="barre"><span style={{ width: `${valeur === null || valeur <= 0 ? 0 : Math.min(100, (valeur / maxRythme) * 100)}%` }} /></div>
              <div className="discret mini">{aide}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Analyste({ insights }: { insights: Insight[] }) {
  return (
    <section className="section">
      <div className="section-entete">
        <h2>Analyste automatique</h2>
        <span className="discret">Basé sur vos chiffres réels</span>
      </div>
      <p className="discret expert-note">
        Ce module applique des règles claires à vos données et indique, pour chaque conseil, la donnée qui le justifie.
        Ce n’est pas une IA générative : il ne devine rien et ne remplace pas votre jugement.
      </p>
      {insights.length === 0 ? (
        <Vide titre="Pas encore assez de données">Les conseils apparaîtront après les premiers relevés.</Vide>
      ) : (
        <div className="analyste">
          {insights.map((i, k) => (
            <article key={k} className={`conseil ${i.niveau}`}>
              <div className="conseil-icone" aria-hidden="true">{ICONES[i.niveau]}</div>
              <div>
                <h3>{i.titre}</h3>
                <p>{i.detail}</p>
                {i.action && <p className="action"><strong>Action :</strong> {i.action}</p>}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

const STYLE_INFOBULLE = {
  background: '#ffffff',
  border: '1px solid rgba(13,17,23,0.12)',
  borderRadius: 12,
};

function Courbes({ x }: { x: Expert }) {
  const abonnes = x.series.abonnes.map((a) => ({ libelle: etiquette(a.jour), abonnes: a.abonnes }));
  const pubs = x.series.publicationsParJour.map((j) => ({ libelle: etiquette(j.jour), publications: j.publications }));

  return (
    <div className="duo">
      <div className="carte expert-graphe">
        <h3>Abonnés et percées</h3>
        <p className="discret mini">
          Traits verticaux : jours de gain exceptionnel (au-delà de {nombre(Math.round(x.series.seuilPercee))} abonnés en un jour).
        </p>
        <div className="graphe">
          {abonnes.length < 2 ? (
            <Vide titre="Pas encore assez de relevés">La courbe apparaît après au moins deux relevés d’abonnés.</Vide>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={abonnes}>
                <defs>
                  <linearGradient id="courbe-expert" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1f5c46" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="#1f5c46" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(13,17,23,0.08)" vertical={false} />
                <XAxis dataKey="libelle" stroke="#7b8494" tickLine={false} axisLine={false} fontSize={11} minTickGap={24} />
                <YAxis stroke="#7b8494" tickLine={false} axisLine={false} fontSize={11} width={58} tickFormatter={(v) => nombre(Number(v))} />
                <Tooltip contentStyle={STYLE_INFOBULLE} labelStyle={{ color: '#4b5563' }} formatter={(v) => [nombre(Number(v)), 'Abonnés']} />
                {x.percees.map((p) => (
                  <ReferenceLine key={p.jour} x={etiquette(p.jour)} stroke="#c2553a" strokeDasharray="4 4"
                    label={{ value: `+${p.gain}`, fill: '#c2553a', fontSize: 12, position: 'top' }} />
                ))}
                <Area type="monotone" dataKey="abonnes" stroke="#1f5c46" strokeWidth={2.5} fill="url(#courbe-expert)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="carte expert-graphe">
        <h3>Publications par jour</h3>
        <p className="discret mini">Les jours sans publication comptent pour zéro.</p>
        <div className="graphe">
          {pubs.length === 0 ? (
            <Vide titre="Aucune publication sur la période" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={pubs}>
                <CartesianGrid stroke="rgba(13,17,23,0.08)" vertical={false} />
                <XAxis dataKey="libelle" stroke="#7b8494" tickLine={false} axisLine={false} fontSize={11} minTickGap={24} />
                <YAxis stroke="#7b8494" tickLine={false} axisLine={false} fontSize={11} width={32} allowDecimals={false} />
                <Tooltip contentStyle={STYLE_INFOBULLE} labelStyle={{ color: '#4b5563' }} formatter={(v) => [nombre(Number(v)), 'Publications']} cursor={{ fill: 'rgba(13,17,23,0.04)' }} />
                <Bar dataKey="publications" fill="#1f5c46" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}

function Formats({ x }: { x: Expert }) {
  const max = Math.max(1, ...x.formats.map((f) => f.scoreMoyen ?? 0));
  return (
    <div className="carte expert-graphe">
      <h3>Formats qui marchent</h3>
      <p className="discret mini">Réactions et commentaires moyens par publication. Les formats « À compléter » sont exclus.</p>
      {x.formats.length === 0 ? (
        <Vide titre="Aucun format renseigné" />
      ) : (
        <ul className="formats">
          {x.formats.map((f) => (
            <li key={f.format}>
              <div className="rythme-entete">
                <span>{f.format} <span className="discret">({nombre(f.publications)} pub.)</span></span>
                <strong>{decimal(f.scoreMoyen)}</strong>
              </div>
              <div className="barre"><span style={{ width: `${((f.scoreMoyen ?? 0) / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Creneaux({ x }: { x: Expert }) {
  const max = Math.max(1, ...x.creneaux.heatmap.flat().map((c) => c.scoreMoyen ?? 0));
  return (
    <div className="carte expert-graphe">
      <h3>Jours et heures efficaces</h3>
      <p className="discret mini">Plus la case est lumineuse, plus l’engagement moyen est fort. Heures de Madagascar.</p>
      <div className="heatmap-zone">
        <div className="heatmap" role="table" aria-label="Engagement moyen par jour et par heure">
          <div className="hm-tete" />
          {Array.from({ length: 24 }, (_, h) => (
            <div key={`h${h}`} className="hm-tete">{h % 3 === 0 ? `${h} h` : ''}</div>
          ))}
          {x.creneaux.heatmap.map((ligne, j) => (
            <Fragment key={`j${j}`}>
              <div className="hm-jour">{(ligne[0]?.jour ?? '').slice(0, 3)}</div>
              {ligne.map((c) => {
                const vide = c.scoreMoyen === null;
                const intensite = vide ? 0 : 0.12 + 0.88 * ((c.scoreMoyen ?? 0) / max);
                const infobulle = vide
                  ? `${c.jour} ${c.heure} h : aucune publication`
                  : `${c.jour} ${c.heure} h : ${c.publications} publication(s), ${decimal(c.scoreMoyen)} en moyenne`;
                return (
                  <div
                    key={`c${c.heure}`}
                    className={`hm-case${vide ? ' vide' : ''}`}
                    title={infobulle}
                    style={vide ? undefined : { background: `rgba(31, 92, 70, ${intensite.toFixed(2)})` }}
                  />
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
      {x.creneaux.meilleurs.length > 0 ? (
        <p className="mini" style={{ marginTop: 12 }}>
          Meilleurs créneaux (au moins 3 publications) : {x.creneaux.meilleurs.map((m) => `${m.jour} ${m.heure} h`).join(' · ')}
        </p>
      ) : (
        <p className="discret mini" style={{ marginTop: 12 }}>Les meilleurs créneaux apparaîtront avec au moins 3 publications par créneau.</p>
      )}
    </div>
  );
}

function Top({ x }: { x: Expert }) {
  if (x.top.length === 0) return <Vide titre="Pas encore de publication analysée" />;
  return (
    <ol className="top">
      {x.top.map((t) => (
        <li key={t.publication.id} className="top-ligne">
          <span className="top-rang">#{t.rang}</span>
          <div className="top-vignette">
            <ImagePublication src={sourceImage({ id: t.publication.id, a_photo: t.publication.aPhoto })} code={x.page.code} />
          </div>
          <div className="top-corps">
            <div className="pastilles">
              <span className="pastille">{t.publication.format ?? A_COMPLETER}</span>
              <span className="pastille engagement">{nombre(t.score)} réactions et commentaires</span>
            </div>
            <div className="discret mini">{dateLocale(t.publication.publieeAt)}</div>
            <p className="texte-court">{t.publication.texte || 'Publication sans texte'}</p>
            <ul className="raisons">
              {t.raisons.map((r) => <li key={r}>{r}</li>)}
            </ul>
            {t.publication.lien && (
              <a className="lien-discret mini" href={t.publication.lien} target="_blank" rel="noreferrer">
                <ExternalLink size={14} /> Ouvrir sur Facebook
              </a>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Qualite({ q }: { q: Expert['qualite'] }) {
  const lignes: [string, number, number, string][] = [
    ['Publications avec photo', q.avecPhoto, q.publications, 'Une capture ajoutée complète la galerie.'],
    ['Partages connus', q.partagesConnus, q.publications, 'Certaines sources ne renvoient pas les partages.'],
    ['Impressions connues', q.impressionsConnues, q.publications, 'Elles mesurent la visibilité des publications.'],
    ['Vidéos avec nombre de vues', q.videosAvecVues, q.videos, 'Les vues vidéo ne sont pas toujours renvoyées.'],
  ];
  return (
    <div className="carte expert-graphe">
      <h3>Qualité des données</h3>
      <p className="discret mini">Plus la barre est pleine, plus l’analyse repose sur des chiffres réels.</p>
      <ul className="formats">
        {lignes.map(([libelle, bon, total, aide]) => {
          const pct = total > 0 ? (bon / total) * 100 : 0;
          return (
            <li key={libelle}>
              <div className="rythme-entete">
                <span>{libelle}</span>
                <strong>{total > 0 ? `${nombre(bon)} / ${nombre(total)}` : A_COMPLETER}</strong>
              </div>
              <div className="barre"><span style={{ width: `${pct}%` }} /></div>
              <div className="discret mini">{aide}</div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AjoutCapture({ publications, peutAjouter, onAjoutee }: {
  publications: Publication[]; peutAjouter: boolean; onAjoutee: () => void;
}) {
  const sansPhoto = publications.filter((p) => !sourceImage(p));
  const [choisie, setChoisie] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [etat, setEtat] = useState<{ type: 'ok' | 'erreur'; texte: string } | null>(null);
  const entree = useRef<HTMLInputElement>(null);

  const envoyer = useCallback(async (publicationId: string, fichier: File) => {
    setEnvoi(true);
    setEtat(null);
    try {
      const image = await versJpeg(fichier);
      await api(`/medias/posts/${publicationId}/capture`, { method: 'POST', body: JSON.stringify({ image }) });
      setEtat({ type: 'ok', texte: 'Photo enregistrée. Elle apparaît dans la galerie et compte dans l’analyse.' });
      onAjoutee();
    } catch (e) {
      setEtat({ type: 'erreur', texte: (e as Error).message });
    } finally {
      setEnvoi(false);
    }
  }, [onAjoutee]);

  // Coller une capture (Ctrl+V) après avoir choisi une publication dans la liste.
  useEffect(() => {
    if (!peutAjouter) return;
    const coller = (e: ClipboardEvent) => {
      const elements = e.clipboardData?.items;
      if (!elements || !choisie) return;
      for (let i = 0; i < elements.length; i++) {
        const element = elements[i];
        if (element?.type.startsWith('image/')) {
          const fichier = element.getAsFile();
          if (fichier) {
            e.preventDefault();
            void envoyer(choisie, fichier);
          }
          return;
        }
      }
    };
    window.addEventListener('paste', coller);
    return () => window.removeEventListener('paste', coller);
  }, [peutAjouter, choisie, envoyer]);

  function ouvrirPour(publicationId: string) {
    setChoisie(publicationId);
    entree.current?.click();
  }

  function surChoix(ev: ChangeEvent<HTMLInputElement>) {
    const fichier = ev.target.files?.[0];
    ev.target.value = '';
    if (fichier && choisie) void envoyer(choisie, fichier);
  }

  return (
    <section className="section">
      <div className="section-entete">
        <h2>Ajouter une photo</h2>
        <span className="discret">{nombre(sansPhoto.length)} publication(s) sans photo</span>
      </div>
      <div className="carte expert-graphe">
        <p className="discret mini">
          Choisissez une publication puis importez une capture d’écran ou une photo. Vous pouvez aussi la coller avec Ctrl+V
          après avoir choisi la publication. L’image est redimensionnée automatiquement.
        </p>
        {!peutAjouter && <p className="discret mini">Lecture seule : un éditeur ou un administrateur peut ajouter des photos.</p>}
        {sansPhoto.length === 0 ? (
          <Vide titre="Toutes les publications ont une photo" />
        ) : (
          <ul className="capture-liste">
            {sansPhoto.slice(0, 15).map((p) => (
              <li key={p.id} className={choisie === p.id ? 'choisie' : undefined}>
                <div>
                  <strong>{p.format ?? A_COMPLETER}</strong> · <span className="discret">{dateLocale(p.published_at)}</span>
                  <div className="discret mini">{p.caption ? p.caption.slice(0, 90) : 'Publication sans texte'}</div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                  {peutAjouter && (
                    <button type="button" className="secondaire" disabled={envoi} onClick={() => ouvrirPour(p.id)}>
                      <Upload size={16} /> {envoi && choisie === p.id ? 'Envoi…' : 'Ajouter'}
                    </button>
                  )}
                  {p.permalink && (
                    <a className="lien-discret mini" href={p.permalink} target="_blank" rel="noreferrer" aria-label="Ouvrir sur Facebook">
                      <ExternalLink size={16} />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {sansPhoto.length > 15 && <p className="discret mini" style={{ marginTop: 10 }}>Les 15 plus récentes sont affichées.</p>}
        {etat && <p className={etat.type === 'ok' ? 'ok' : 'erreur'} style={{ marginTop: 12 }}>{etat.texte}</p>}
        <input ref={entree} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={surChoix} />
      </div>
    </section>
  );
}
