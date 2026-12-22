import { useMemo, useState, type ReactNode } from 'react';
import { useLoaderData } from 'react-router-dom';
import type { Person } from '@kindred/types';
import { MOBILE_QUERY, useMediaQuery } from '../use-media-query';
import { ChevronLeftIcon, ChevronRightIcon } from '../components/icons';
import {
  CLOSE_DEGREE,
  buildEntries,
  entriesByDay,
  entryTitle,
  isCloseEnough,
  nextOccurrences,
  type CalendarEntry,
  type CalendarEntryKind,
  type UpcomingEntry,
} from './calendar-entries';

const WEEK_DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTH_FORMATTER = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const SHORT_MONTH_FORMATTER = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric' });

/** O que cada tipo de data mostra na grade (RN-020). */
const KIND_STYLE: Record<CalendarEntryKind, { icon: string; className: string; label: string }> = {
  BIRTHDAY: { icon: '🎂', className: 'is-birthday', label: 'Aniversário' },
  MEMORIAL_BIRTHDAY: { icon: '🎂', className: 'is-memorial', label: 'Aniversário (falecido)' },
  DEATH: { icon: '🕯️', className: 'is-death', label: 'Falecimento' },
};

function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function toTitleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function UpcomingTable({
  title,
  entries,
  empty,
}: {
  title: string;
  entries: UpcomingEntry[];
  empty: string;
}) {
  return (
    <div className="calendar-upcoming-card">
      <h3>{title}</h3>
      {entries.length === 0 ? (
        <p className="calendar-empty-text">{empty}</p>
      ) : (
        <div className="table-scroll">
          <table className="calendar-upcoming-table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Data</th>
                <th>Dias faltantes</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.key}>
                  <td title={entryTitle(entry, entry.nextDate)}>
                    {entry.kind === 'MEMORIAL_BIRTHDAY' && (
                      <span className="calendar-memorial-mark" aria-hidden="true">
                        🕯️{' '}
                      </span>
                    )}
                    {entry.name}
                  </td>
                  <td>{entry.nextDate.toLocaleDateString('pt-BR')}</td>
                  <td>{entry.daysUntil}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * O mês no celular (ADR-029). Uma grade de sete colunas em 375px dá ~45px por
 * dia — não cabe nome nenhum, e o mês vira uma parede de bolinhas. Aqui o mês é
 * lido como agenda: só os dias que têm alguma data, um por linha, com o nome
 * inteiro visível. Os dias vazios não somem por descuido — num mês típico eles
 * são a maioria, e listá-los empurraria o que interessa para fora da tela.
 */
function MonthAgenda({
  year,
  monthIndex,
  daysInMonth,
  byDay,
  todayDay,
  isCurrentMonth,
  renderChip,
}: {
  year: number;
  monthIndex: number;
  daysInMonth: number;
  byDay: Map<number, CalendarEntry[]>;
  todayDay: number;
  isCurrentMonth: boolean;
  renderChip: (entry: CalendarEntry) => ReactNode;
}) {
  const days = Array.from({ length: daysInMonth }, (_, idx) => idx + 1).filter(
    (day) => (byDay.get(day) ?? []).length > 0,
  );

  if (days.length === 0) {
    return <p className="calendar-empty-text">Nenhuma data neste mês.</p>;
  }

  return (
    <ol className="calendar-agenda">
      {days.map((day) => {
        const isToday = isCurrentMonth && day === todayDay;
        return (
          <li key={day} className={`calendar-agenda-day${isToday ? ' is-today' : ''}`}>
            <div className="calendar-agenda-date">
              <span className="calendar-agenda-number">{day}</span>
              <span className="calendar-agenda-weekday">
                {WEEK_DAYS[new Date(year, monthIndex, day).getDay()]}
              </span>
            </div>
            <div className="calendar-agenda-entries">
              {(byDay.get(day) ?? []).map(renderChip)}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function CalendarPage() {
  const people = useLoaderData() as Person[];

  // O mês navegado é guardado como par de números, não como `Date`: um `Date` em
  // estado é objeto mutável, e memoizar em cima dele faz o compilador do React
  // desistir de otimizar a tela inteira.
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), monthIndex: now.getMonth() };
  });
  // O calendário abre respondendo "a quem eu dou parabéns?": só quem está vivo
  // (RN-020) e só parente próximo (RN-029). O resto está a um toque.
  const [showDeaths, setShowDeaths] = useState(false);
  const [closeOnly, setCloseOnly] = useState(true);

  const { year, monthIndex } = cursor;
  const currentMonthDate = new Date(year, monthIndex, 1);

  const entries = useMemo(
    () => buildEntries(closeOnly ? people.filter(isCloseEnough) : people, showDeaths),
    [people, showDeaths, closeOnly],
  );

  const daysInMonth = getDaysInMonth(year, monthIndex);
  const firstDayWeekIndex = new Date(year, monthIndex, 1).getDay();

  const byDay = useMemo(
    () => entriesByDay(entries, monthIndex),
    [entries, monthIndex],
  );

  // Numa tela estreita "Agosto de 2026" quebra em três linhas entre as setas.
  const compact = useMediaQuery(MOBILE_QUERY);
  const monthLabel = toTitleCase(
    (compact ? SHORT_MONTH_FORMATTER : MONTH_FORMATTER).format(currentMonthDate),
  );

  const startOfToday = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const nextBirthdays = useMemo(
    () =>
      nextOccurrences(
        entries,
        ['BIRTHDAY', 'MEMORIAL_BIRTHDAY'],
        startOfToday,
        5,
      ),
    [entries, startOfToday],
  );

  const nextDeaths = useMemo(
    () => nextOccurrences(entries, ['DEATH'], startOfToday, 5),
    [entries, startOfToday],
  );

  const today = new Date();
  const todayYear = today.getFullYear();
  const todayMonth = today.getMonth();
  const todayDay = today.getDate();

  function shiftMonth(step: number) {
    setCursor((prev) => {
      const shifted = new Date(prev.year, prev.monthIndex + step, 1);
      return { year: shifted.getFullYear(), monthIndex: shifted.getMonth() };
    });
  }

  function renderChip(entry: CalendarEntry) {
    const style = KIND_STYLE[entry.kind];
    const occurrence = new Date(year, entry.month - 1, entry.day);
    return (
      <div
        key={entry.key}
        className={`calendar-birthday-chip ${style.className}`}
        title={entryTitle(entry, occurrence)}
      >
        <span aria-hidden="true">{style.icon} </span>
        {entry.name}
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-heading">
          <h1>Calendário</h1>
          <p className="page-subtitle">Aniversários do mês e quem vem em seguida.</p>
        </div>
        <div className="calendar-filters">
          <label
            className="calendar-toggle"
            title="Esconde os parentes mais distantes que primos em 3º grau. Amigos e conhecidos continuam aparecendo."
          >
            <input
              type="checkbox"
              checked={closeOnly}
              onChange={(e) => setCloseOnly(e.target.checked)}
            />
            Só parentes até {CLOSE_DEGREE}º grau
          </label>
          <label className="calendar-toggle">
            <input
              type="checkbox"
              checked={showDeaths}
              onChange={(e) => setShowDeaths(e.target.checked)}
            />
            Mostrar falecimentos
          </label>
        </div>
      </div>

      <div className="calendar-card">
        <div className="calendar-month-nav">
          <button type="button" className="btn-ghost btn-square" onClick={() => shiftMonth(-1)} aria-label="Mês anterior">
            <ChevronLeftIcon size={18} />
          </button>
          <h2>{monthLabel}</h2>
          <button type="button" className="btn-ghost btn-square" onClick={() => shiftMonth(1)} aria-label="Próximo mês">
            <ChevronRightIcon size={18} />
          </button>
        </div>

        {compact ? (
          <MonthAgenda
            year={year}
            monthIndex={monthIndex}
            daysInMonth={daysInMonth}
            byDay={byDay}
            todayDay={todayDay}
            isCurrentMonth={year === todayYear && monthIndex === todayMonth}
            renderChip={renderChip}
          />
        ) : (
          <div className="calendar-grid">
            {WEEK_DAYS.map((label) => (
              <div key={label} className="calendar-weekday">{label}</div>
            ))}

            {Array.from({ length: firstDayWeekIndex }).map((_, idx) => (
              <div key={`empty-${idx}`} className="calendar-day calendar-day-empty" />
            ))}

            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const isToday = year === todayYear && monthIndex === todayMonth && day === todayDay;

              return (
                <div
                  key={day}
                  className={`calendar-day${isToday ? ' calendar-day-today' : ''}${(byDay.get(day)?.length ?? 0) > 0 ? ' has-entries' : ''}${[0, 6].includes((firstDayWeekIndex + idx) % 7) ? ' is-weekend' : ''}`}
                >
                  <div className="calendar-day-number">{day}</div>
                  {(byDay.get(day) ?? []).map(renderChip)}
                </div>
              );
            })}
          </div>
        )}

        {showDeaths && (
          <div className="calendar-legend">
            {(['BIRTHDAY', 'MEMORIAL_BIRTHDAY', 'DEATH'] as const).map((kind) => (
              <span key={kind} className={`calendar-legend-item ${KIND_STYLE[kind].className}`}>
                <span aria-hidden="true">{KIND_STYLE[kind].icon}</span>
                {KIND_STYLE[kind].label}
              </span>
            ))}
          </div>
        )}
      </div>

      <UpcomingTable
        title="Próximos 5 aniversários"
        entries={nextBirthdays}
        empty={people.length > 0 ? 'Nenhum aniversário com estes filtros.' : 'Nenhum aniversário cadastrado.'}
      />

      {showDeaths && (
        <UpcomingTable
          title="Próximas 5 datas de falecimento"
          entries={nextDeaths}
          empty={closeOnly ? `Nenhuma data de falecimento até o ${CLOSE_DEGREE}º grau.` : 'Nenhuma data de falecimento cadastrada.'}
        />
      )}
    </div>
  );
}
