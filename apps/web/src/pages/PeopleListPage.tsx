import { useEffect, useState } from 'react';
import {
  useLoaderData,
  useNavigate,
  useNavigation,
  useRevalidator,
  useSearchParams,
} from 'react-router-dom';
import { peopleApi } from '../api/people';
import { photoUrl } from '../photo';
import { ageOf, formatPartialDate, getAgeInYears } from '../date';
import type { PeopleSortField, SortDirection } from '@kindred/types';
import type { PeopleListData } from '../loaders';
import {
  serializePeopleListQuery,
  type PeopleListQuery,
} from './people-list-query';
import { RELATIONSHIP_LABELS, SEX_LABELS } from '../labels';
import {
  EditIcon,
  LocationIcon,
  PeopleIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
} from '../components/icons';

const SEARCH_DEBOUNCE_MS = 300;

export default function PeopleListPage() {
  const { query, result } = useLoaderData() as PeopleListData;
  const { data: people, total, page, totalPages } = result;

  const [, setSearchParams] = useSearchParams();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const navigate = useNavigate();

  const loading =
    navigation.state === 'loading' || revalidator.state === 'loading';

  // O texto digitado é estado da UI, não da busca: ele corre à frente da URL até
  // o debounce alcançar. Quando a URL muda **por fora** — voltar do navegador,
  // link colado —, o campo se realinha com ela; ajustar estado durante o render
  // é o jeito que o React recomenda para isso, e não custa um efeito.
  //
  // O que interessa é a URL *mudar*, não o que ela diz agora: entre mandar a
  // busca e o loader responder, a URL ainda mostra o termo velho, e comparar
  // valores nesse intervalo apagaria o que a pessoa digitou. Daí a mudança ser
  // detectada contra o render anterior, e só valer quando o termo novo não é o
  // que este mesmo campo pediu.
  const [searchInput, setSearchInput] = useState(query.search);
  const [lastUrlSearch, setLastUrlSearch] = useState(query.search);
  const [expectedSearch, setExpectedSearch] = useState(query.search);
  if (lastUrlSearch !== query.search) {
    setLastUrlSearch(query.search);
    if (query.search !== expectedSearch) setSearchInput(query.search);
  }

  function go(changes: Partial<PeopleListQuery>) {
    setSearchParams(serializePeopleListQuery({ ...query, ...changes }));
  }

  // Não é o fetch: é a URL alcançando o que já foi digitado. Quem busca é o
  // loader da rota, assim que a URL muda (ADR-010).
  useEffect(() => {
    const term = searchInput.trim();
    if (term === query.search) return;
    const timeoutId = window.setTimeout(() => {
      setExpectedSearch(term);
      setSearchParams(
        serializePeopleListQuery({ ...query, search: term, page: 1 }),
        { replace: true },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timeoutId);
  }, [searchInput, query, setSearchParams]);

  async function handleRemove(id: string, name: string) {
    if (!confirm(`Remover "${name}"?`)) return;
    await peopleApi.remove(id);
    revalidator.revalidate();
  }

  function getYearsSinceDate(dateStr?: string | null) {
    if (!dateStr) return null;
    return getAgeInYears(dateStr, undefined);
  }

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-heading">
          <h1>Pessoas</h1>
          <p className="page-subtitle">
            Todo mundo que você cadastrou, com o parentesco já calculado.
          </p>
        </div>
        <button className="btn-primary btn-with-icon" onClick={() => navigate('/people/new')}>
          <PlusIcon size={18} />
          Adicionar pessoa
        </button>
      </div>

      <div className="toolbar-card">
        <div className="list-toolbar">
          <div className="form-group list-search">
            <label htmlFor="busca">Busca</label>
            <div className="input-with-icon">
              <SearchIcon size={18} />
              <input
                id="busca"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder='Ex: Maria, Avó, Primo'
                autoComplete="off"
              />
            </div>
          </div>
          <div className="list-sort">
            <div className="form-group">
              <label htmlFor="ordenar-por">Ordenar por</label>
              <select
                id="ordenar-por"
                value={query.sortBy}
                onChange={(e) =>
                  go({ sortBy: e.target.value as PeopleSortField, page: 1 })
                }
              >
                <option value="name">Nome</option>
                <option value="birthDate">Data de nascimento</option>
                <option value="age">Idade</option>
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="direcao">Direção</label>
              <select
                id="direcao"
                value={query.sortDirection}
                onChange={(e) =>
                  go({
                    sortDirection: e.target.value as SortDirection,
                    page: 1,
                  })
                }
              >
                <option value="asc">Ascendente</option>
                <option value="desc">Descendente</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {loading && <div className="loading">Carregando...</div>}

      {!loading && people.length === 0 && (
        <div className="empty-state">
          <span className="empty-state-icon"><PeopleIcon size={28} /></span>
          <p>{query.search ? 'Nenhuma pessoa encontrada para esta busca.' : 'Nenhuma pessoa cadastrada ainda.'}</p>
        </div>
      )}

      <div className={`person-list${loading ? ' is-loading' : ''}`}>
      {people.map((person) => {
        const isDead = Boolean(person.deceased || person.deathDate);
        const ageNow = ageOf(person.birthDate, undefined);
        const ageAtDeath = ageOf(person.birthDate, person.deathDate);
        const yearsSinceDeath = getYearsSinceDate(person.deathDate);
        const ageLabel = isDead ? ageAtDeath : ageNow;
        const foto = photoUrl(person);
        const parents = [person.father?.name, person.mother?.name].filter(Boolean).join(' e ');

        return (
          <article
            className={`card person-card${person.isCentralUser ? ' is-central' : ''}${isDead ? ' is-deceased' : ''}`}
            key={person.id}
          >
            <div className={`avatar avatar-${(person.sex ?? 'unknown').toLowerCase()}`}>
              {foto
                ? <img src={foto} alt={person.name} />
                : person.name.charAt(0).toUpperCase()}
            </div>
            <div className="card-body">
              <h3 className="person-title">
                <span className="person-name">{person.name}</span>
                {isDead && <span className="person-dagger" title="Falecido">†</span>}
                {ageLabel !== null && (
                  <span className="person-age">
                    {/* O `~` avisa que a data é parcial e a conta pode errar por um ano. */}
                    {ageLabel.approximate ? '~' : ''}{ageLabel.years} anos
                  </span>
                )}
                {person.isCentralUser && <span className="person-you">Você</span>}
              </h3>
              <div className="person-tags">
                <span className={`badge badge-${person.relationshipType}`}>
                  {RELATIONSHIP_LABELS[person.relationshipType]}
                </span>
                {person.kinshipDegree && !person.isCentralUser && (
                  <span className="kinship-pill">{person.kinshipDegree}</span>
                )}
              </div>
              <p className="person-facts">
                {person.sex && (
                  <span className="person-meta">{SEX_LABELS[person.sex]}</span>
                )}
                {person.birthDate && (
                  <span className="person-meta">Nasc. {formatPartialDate(person.birthDate)}</span>
                )}
                {person.deathDate && (
                  <span className="person-meta is-faint">† {formatPartialDate(person.deathDate)}</span>
                )}
                {person.deceased && !person.deathDate && (
                  <span className="person-meta is-faint">† Falecido</span>
                )}
                {isDead && yearsSinceDeath !== null && (
                  <span className="person-meta is-faint">
                    há {yearsSinceDeath} ano{yearsSinceDeath === 1 ? '' : 's'}
                  </span>
                )}
                {person.location && (
                  <span className="person-meta">
                    <LocationIcon size={13} />
                    {person.location.name}
                  </span>
                )}
              </p>
              {parents && (
                <p className="person-sub">
                  <span className="person-sub-label">Filho(a) de</span> {parents}
                </p>
              )}
            </div>
            <div className="card-actions">
              <button
                className="btn-icon"
                title="Editar"
                aria-label={`Editar ${person.name}`}
                onClick={() => navigate(`/people/${person.id}/edit`)}
              >
                <EditIcon size={18} />
              </button>
              {!person.isCentralUser && (
                <button
                  className="btn-icon danger"
                  title="Remover"
                  aria-label={`Remover ${person.name}`}
                  onClick={() => handleRemove(person.id, person.name)}
                >
                  <TrashIcon size={18} />
                </button>
              )}
            </div>
          </article>
        );
      })}
      </div>

      {!loading && total > 0 && (
        <div className="pagination">
          <span className="pagination-total">{total} pessoa(s) encontrada(s)</span>
          <div className="pagination-controls">
            <button
              className="btn-ghost"
              onClick={() => go({ page: Math.max(1, page - 1) })}
              disabled={page <= 1}
            >
              ← Anterior
            </button>
            <span className="pagination-page">Página {page} de {totalPages}</span>
            <button
              className="btn-ghost"
              onClick={() => go({ page: Math.min(totalPages, page + 1) })}
              disabled={page >= totalPages}
            >
              Próxima →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
