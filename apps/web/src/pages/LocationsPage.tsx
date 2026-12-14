import { useState } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router-dom';
import { locationsApi } from '../api/locations';
import type { Location } from '@kindred/types';
import { EditIcon, LocationIcon, PlusIcon, TrashIcon } from '../components/icons';

export default function LocationsPage() {
  const locations = useLoaderData() as Location[];
  const revalidator = useRevalidator();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();

  const loading = revalidator.state === 'loading';

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setAdding(true);
    try {
      await locationsApi.create({ name: newName.trim() });
      setNewName('');
      revalidator.revalidate();
    } finally {
      setAdding(false);
    }
  }

  function startEdit(loc: Location) {
    setEditingId(loc.id);
    setEditName(loc.name);
  }

  async function handleSaveEdit(id: string) {
    if (!editName.trim()) return;
    await locationsApi.update(id, { name: editName.trim() });
    setEditingId(null);
    revalidator.revalidate();
  }

  async function handleRemove(id: string, name: string) {
    if (!confirm(`Remover "${name}"?`)) return;
    await locationsApi.remove(id);
    revalidator.revalidate();
  }

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-heading">
          <h1>Locais de convívio</h1>
          <p className="page-subtitle">
            Onde cada pessoa entra na sua vida — cidade, escola, trabalho, vizinhança.
          </p>
        </div>
        <button className="btn-ghost" onClick={() => navigate('/people')}>
          ← Pessoas
        </button>
      </div>

      <div className="toolbar-card">
        <form onSubmit={handleAdd} className="inline-add-form">
          <div className="form-group">
            <label htmlFor="novo-local">Novo local</label>
            <input
              id="novo-local"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="ex: Faculdade USP, Vizinhança, Trabalho..."
            />
          </div>
          <button type="submit" className="btn-primary btn-with-icon" disabled={adding || !newName.trim()}>
            <PlusIcon size={18} />
            Adicionar
          </button>
        </form>
      </div>

      {loading && <div className="loading">Carregando...</div>}

      {!loading && locations.length === 0 && (
        <div className="empty-state">
          <span className="empty-state-icon"><LocationIcon size={28} /></span>
          <p>Nenhum local cadastrado ainda.</p>
        </div>
      )}

      <div className="location-list">
      {locations.map((loc) => (
        <div className={`card location-card${editingId === loc.id ? ' is-editing' : ''}`} key={loc.id}>
          <span className="location-icon" aria-hidden="true">
            <LocationIcon size={18} />
          </span>
          <div className="card-body">
            {editingId === loc.id ? (
              <input
                autoFocus
                aria-label="Nome do local"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveEdit(loc.id);
                  if (e.key === 'Escape') setEditingId(null);
                }}
              />
            ) : (
              <h3>{loc.name}</h3>
            )}
          </div>
          <div className="card-actions">
            {editingId === loc.id ? (
              <>
                <button className="btn-primary" onClick={() => handleSaveEdit(loc.id)}>Salvar</button>
                <button className="btn-ghost" onClick={() => setEditingId(null)}>Cancelar</button>
              </>
            ) : (
              <>
                <button className="btn-icon" title="Editar" aria-label={`Editar ${loc.name}`} onClick={() => startEdit(loc)}>
                  <EditIcon size={18} />
                </button>
                <button className="btn-icon danger" title="Remover" aria-label={`Remover ${loc.name}`} onClick={() => handleRemove(loc.id, loc.name)}>
                  <TrashIcon size={18} />
                </button>
              </>
            )}
          </div>
        </div>
      ))}
      </div>
    </div>
  );
}
