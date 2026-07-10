import { useState, useEffect } from 'react';

// ---------- Utilidades ----------

let contadorId = 0;
const uid = () => `${Date.now()}_${contadorId++}`;

const normalizar = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');

// Divide el pool de parejas (en orden de inscripción) en dos lados, agrupando
// de a bloques de 4: de cada bloque, la primera mitad va a la izquierda y la
// segunda a la derecha.
// Ej: 10 parejas -> Izq: [1,2,5,6,9]  Der: [3,4,7,8,10]
// Ej: 11 parejas -> Izq: [1,2,5,6,9,10]  Der: [3,4,7,8,11]
function dividirEnLados(parejas) {
  const izquierda = [];
  const derecha = [];
  let i = 0;
  while (i < parejas.length) {
    const bloque = parejas.slice(i, i + 4);
    const mitad = Math.ceil(bloque.length / 2);
    izquierda.push(...bloque.slice(0, mitad));
    derecha.push(...bloque.slice(mitad));
    i += 4;
  }
  return { izquierda, derecha };
}

// Empareja el pool RESPETANDO EL ORDEN recibido (sin sortear).
// Si el número de parejas es impar, alguien queda libre: se busca desde el
// final de la lista a la primera pareja que TODAVÍA no haya tenido un libre
// antes, para que nadie pase gratis dos veces.
function armarLlaves(pool, numero) {
  if (pool.length % 2 === 0) {
    const llaves = [];
    for (let i = 0; i < pool.length; i += 2) {
      llaves.push({ id: uid(), parejaA: pool[i], parejaB: pool[i + 1], ganadorId: null, bye: false });
    }
    return { id: uid(), numero, llaves };
  }

  let indiceLibre = pool.length - 1;
  while (indiceLibre >= 0 && pool[indiceLibre].yaTuvoLibre) {
    indiceLibre--;
  }
  if (indiceLibre < 0) indiceLibre = pool.length - 1; // ya todos tuvieron un libre alguna vez

  const libre = { ...pool[indiceLibre], yaTuvoLibre: true };
  const resto = pool.filter((_, i) => i !== indiceLibre);

  const llaves = [];
  for (let i = 0; i < resto.length; i += 2) {
    llaves.push({ id: uid(), parejaA: resto[i], parejaB: resto[i + 1], ganadorId: null, bye: false });
  }
  llaves.push({ id: uid(), parejaA: libre, parejaB: null, ganadorId: libre.id, bye: true });

  return { id: uid(), numero, llaves };
}

function nombreRonda(ronda) {
  if (ronda.llaves.length === 1) return 'Semifinal';
  return `Ronda ${ronda.numero}`;
}

// Un re-enganche nunca debe generar un libre. Para eso, la cantidad de
// parejas re-enganchadas HACIA UN LADO tiene que tener la MISMA PARIDAD que
// la cantidad de ganadores que avanzan sin reenganche en ESE lado
// (0 siempre es válido: no reenganchar).
function reengancheValido(baseCount, reengancheCount) {
  if (reengancheCount === 0) return true;
  return reengancheCount % 2 === baseCount % 2;
}

function iniciarLado(pool) {
  if (pool.length <= 1) {
    return { rondas: [], pendientesReenganche: [], finalista: pool[0] ?? null };
  }
  const ronda1 = armarLlaves(pool, 1);
  return { rondas: [ronda1], pendientesReenganche: [], finalista: null };
}

// Genera la siguiente ronda de UN lado. Los ganadores se toman en el mismo
// orden de las llaves (bracket coherente). Las re-enganchadas (que pueden
// venir de cualquiera de los dos lados) tienen prioridad: se cruzan primero
// entre sí, en el orden en que se seleccionaron para este lado.
function generarRondaLado(ladoState, numero) {
  const rondaActual = ladoState.rondas[ladoState.rondas.length - 1];
  const ganadores = rondaActual.llaves.map((l) =>
    l.bye ? l.parejaA : l.ganadorId === l.parejaA.id ? l.parejaA : l.parejaB
  );

  const pendientes = ladoState.pendientesReenganche;
  const llavesReenganche = [];
  let sobrante = null;
  for (let i = 0; i < pendientes.length; i += 2) {
    const a = pendientes[i];
    const b = pendientes[i + 1];
    if (b) {
      llavesReenganche.push({ id: uid(), parejaA: a, parejaB: b, ganadorId: null, bye: false });
    } else {
      sobrante = a;
    }
  }

  const poolNormal = sobrante ? [...ganadores, sobrante] : ganadores;
  const total = ganadores.length + pendientes.length;

  if (total <= 1) {
    return { ...ladoState, finalista: poolNormal[0] ?? ganadores[0] ?? null, pendientesReenganche: [] };
  }

  const rondaNormal = armarLlaves(poolNormal, numero);
  const nueva = { id: uid(), numero, llaves: [...llavesReenganche, ...rondaNormal.llaves] };

  return { ...ladoState, rondas: [...ladoState.rondas, nueva], pendientesReenganche: [] };
}

const LADO_INICIAL_VACIO = { rondas: [], pendientesReenganche: [], finalista: null };

const ESTADO_INICIAL = {
  fase: 'inscripcion', // 'inscripcion' | 'torneo'
  parejas: [], // [{id, nombre, reengancheCount, yaTuvoLibre}] durante inscripción
  lados: { izquierda: { ...LADO_INICIAL_VACIO }, derecha: { ...LADO_INICIAL_VACIO } },
  eliminados: [], // lista ÚNICA y global: [{id, nombre, reengancheCount, origenLado}]
  campeon: null,
};

export default function App() {
  const [estado, setEstado] = useState(() => {
    try {
      const guardado = JSON.parse(localStorage.getItem('torneoTruco'));
      return guardado ? { ...ESTADO_INICIAL, ...guardado } : ESTADO_INICIAL;
    } catch {
      return ESTADO_INICIAL;
    }
  });

  const { fase, parejas, lados, eliminados, campeon } = estado;

  useEffect(() => {
    localStorage.setItem('torneoTruco', JSON.stringify(estado));
  }, [estado]);

  const set = (patch) => setEstado((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));

  // ---------- Inscripción ----------

  const [nombre, setNombre] = useState('');
  const [errorNombre, setErrorNombre] = useState('');

  const agregarPareja = () => {
    const limpio = nombre.trim();
    if (!limpio) return;

    const yaExiste = parejas.some((p) => normalizar(p.nombre) === normalizar(limpio));
    if (yaExiste) {
      setErrorNombre(`Ya hay una pareja anotada como "${limpio}". Usá otro nombre.`);
      return;
    }

    setErrorNombre('');
    set((p) => ({
      parejas: [...p.parejas, { id: uid(), nombre: limpio, reengancheCount: 0, yaTuvoLibre: false }],
    }));
    setNombre('');
  };

  const quitarPareja = (id) => {
    set((p) => ({ parejas: p.parejas.filter((x) => x.id !== id) }));
  };

  const iniciarTorneo = () => {
    if (parejas.length < 2) return;
    const { izquierda, derecha } = dividirEnLados(parejas);
    set({
      lados: { izquierda: iniciarLado(izquierda), derecha: iniciarLado(derecha) },
      fase: 'torneo',
      parejas: [],
      eliminados: [],
      campeon: null,
    });
  };

  // ---------- Torneo: acciones ----------

  const marcarGanador = (lado, llaveId, ganadorId) => {
    const ladoState = lados[lado];
    const rondaActual = ladoState.rondas[ladoState.rondas.length - 1];
    const llave = rondaActual.llaves.find((l) => l.id === llaveId);
    if (!llave || llave.ganadorId) return;
    const perdedor = llave.parejaA.id === ganadorId ? llave.parejaB : llave.parejaA;

    set((p) => ({
      lados: {
        ...p.lados,
        [lado]: {
          ...p.lados[lado],
          rondas: p.lados[lado].rondas.map((r, idx) =>
            idx !== p.lados[lado].rondas.length - 1
              ? r
              : { ...r, llaves: r.llaves.map((l) => (l.id === llaveId ? { ...l, ganadorId } : l)) }
          ),
        },
      },
      eliminados: perdedor ? [...p.eliminados, { ...perdedor, origenLado: lado }] : p.eliminados,
    }));
  };

  // Re-engancha una pareja (de cualquier lado) HACIA el lado indicado.
  const seleccionarReenganche = (ladoDestino, pareja) => {
    const usados = pareja.reengancheCount || 0;
    if (usados >= 2) return;
    const nuevoCount = usados + 1;
    const tipo = nuevoCount === 1 ? 'Primer Reenganche' : 'Segundo Reenganche';
    const actualizada = { ...pareja, reengancheCount: nuevoCount, reengancheTipo: tipo };
    set((p) => ({
      eliminados: p.eliminados.filter((x) => x.id !== pareja.id),
      lados: {
        ...p.lados,
        [ladoDestino]: {
          ...p.lados[ladoDestino],
          pendientesReenganche: [...p.lados[ladoDestino].pendientesReenganche, actualizada],
        },
      },
    }));
  };

  const cancelarReenganche = (ladoOrigen, pareja) => {
    const revertida = {
      ...pareja,
      reengancheCount: Math.max((pareja.reengancheCount || 1) - 1, 0),
      reengancheTipo: null,
    };
    set((p) => ({
      lados: {
        ...p.lados,
        [ladoOrigen]: {
          ...p.lados[ladoOrigen],
          pendientesReenganche: p.lados[ladoOrigen].pendientesReenganche.filter((x) => x.id !== pareja.id),
        },
      },
      eliminados: [...p.eliminados, revertida],
    }));
  };

  const vaciarEliminados = () => set({ eliminados: [] });

  const generarSiguienteRonda = (lado) => {
    const ladoState = lados[lado];
    const rondaActual = ladoState.rondas[ladoState.rondas.length - 1];
    const baseCount = rondaActual.llaves.length;
    if (!reengancheValido(baseCount, ladoState.pendientesReenganche.length)) return;
    const nuevoLado = generarRondaLado(ladoState, ladoState.rondas.length + 1);
    set((p) => ({
      lados: { ...p.lados, [lado]: nuevoLado },
      // Los eliminados de ESTE lado que no se re-engancharon quedan afuera para siempre.
      // Los del otro lado (que todavía no generó su próxima ronda) se mantienen.
      eliminados: p.eliminados.filter((e) => e.origenLado !== lado),
    }));
  };

  const marcarGanadorFinal = (ganadorId) => {
    const finalista = lados.izquierda.finalista.id === ganadorId ? lados.izquierda.finalista : lados.derecha.finalista;
    set({ campeon: finalista });
  };

  const reiniciarTorneo = () => {
    localStorage.removeItem('torneoTruco');
    setEstado(ESTADO_INICIAL);
  };

  // ---------- Render: Inscripción ----------

  if (fase === 'inscripcion') {
    return (
      <div className="min-h-screen bg-slate-950 text-white">
        <div className="max-w-2xl mx-auto p-6 md:p-10">
          <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-2">Torneo de Truco</p>
          <h1 className="text-4xl font-black mb-8 tracking-tight">Inscripción de Parejas</h1>

          <form
            className="mb-1"
            onSubmit={(e) => {
              e.preventDefault();
              agregarPareja();
            }}
          >
            <div className="flex gap-2">
              <input
                className={`flex-1 bg-slate-900 border outline-none rounded-md p-3 text-white placeholder:text-slate-500
                  ${errorNombre ? 'border-red-500' : 'border-slate-700 focus:border-amber-400'}`}
                value={nombre}
                onChange={(e) => {
                  setNombre(e.target.value);
                  if (errorNombre) setErrorNombre('');
                }}
                placeholder="Nombre de la pareja (ej: Juan y Pedro)"
                autoFocus
              />
              <button className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold px-5 rounded-md transition">
                Agregar
              </button>
            </div>
          </form>
          {errorNombre && <p className="text-red-400 text-xs mb-4">{errorNombre}</p>}
          {!errorNombre && <div className="mb-4" />}

          <div className="flex items-center justify-between mb-3">
            <h2 className="text-slate-400 text-sm font-bold uppercase tracking-wider">
              Parejas inscriptas ({parejas.length})
            </h2>
          </div>

          <ul className="mb-8 divide-y divide-slate-800 border border-slate-800 rounded-md overflow-hidden">
            {parejas.length === 0 && (
              <li className="p-4 text-slate-500 text-sm">Todavía no hay parejas inscriptas.</li>
            )}
            {parejas.map((p, i) => (
              <li key={p.id} className="flex items-center justify-between p-3 bg-slate-900/50">
                <span>
                  <span className="text-amber-400 font-mono text-sm mr-3">{String(i + 1).padStart(2, '0')}</span>
                  {p.nombre}
                </span>
                <button
                  onClick={() => quitarPareja(p.id)}
                  className="text-slate-500 hover:text-red-400 text-xs uppercase font-bold"
                >
                  Quitar
                </button>
              </li>
            ))}
          </ul>

          <button
            disabled={parejas.length < 2}
            onClick={iniciarTorneo}
            className="w-full p-4 rounded-md font-black uppercase tracking-wide transition
              bg-amber-400 text-slate-950 hover:bg-amber-300
              disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
          >
            {parejas.length < 2 ? 'Necesitás al menos 2 parejas' : 'Generar Llaves y Comenzar'}
          </button>
        </div>
      </div>
    );
  }

  // ---------- Render: Torneo (dos lados independientes + Final) ----------

  const finalistaIzq = lados.izquierda.finalista;
  const finalistaDer = lados.derecha.finalista;
  const hayFinal = !!(finalistaIzq && finalistaDer);

  const rondaActualIzq = lados.izquierda.rondas[lados.izquierda.rondas.length - 1];
  const rondaActualDer = lados.derecha.rondas[lados.derecha.rondas.length - 1];
  const rondaCompletaIzq = rondaActualIzq ? rondaActualIzq.llaves.every((l) => l.ganadorId) : false;
  const rondaCompletaDer = rondaActualDer ? rondaActualDer.llaves.every((l) => l.ganadorId) : false;

  const disponibleParaLado = (lado) => {
    if (lado === 'izquierda') return !finalistaIzq && rondaCompletaIzq;
    return !finalistaDer && rondaCompletaDer;
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <div className="max-w-full p-6 md:p-10">
        <div className="flex items-center justify-between mb-8">
          <div>
            <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-1">Torneo de Truco</p>
            <h1 className="text-3xl font-black tracking-tight">Llaves del Torneo</h1>
          </div>
          <button
            onClick={reiniciarTorneo}
            className="text-slate-500 hover:text-red-400 text-xs uppercase font-bold border border-slate-800 rounded-md px-3 py-2"
          >
            Reiniciar Torneo
          </button>
        </div>

        {campeon && (
          <div className="mb-10 bg-gradient-to-r from-amber-500/20 via-amber-400/10 to-transparent border border-amber-400/40 rounded-lg p-8 text-center">
            <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-2">🏆 Campeón del Torneo</p>
            <p className="text-4xl font-black">{campeon.nombre}</p>
          </div>
        )}

        {/* Bracket a dos lados, converge en el centro */}
        <div className="flex justify-center items-stretch gap-6 md:gap-10 overflow-x-auto pb-6">
          <div className="flex items-stretch gap-6 md:gap-10">
            {lados.izquierda.rondas.map((ronda, idx) => (
              <RoundColumn
                key={ronda.id}
                nombre={nombreRonda(ronda)}
                llaves={ronda.llaves}
                jugable={!finalistaIzq && idx === lados.izquierda.rondas.length - 1}
                onElegir={(llaveId, ganadorId) => marcarGanador('izquierda', llaveId, ganadorId)}
              />
            ))}
          </div>

          <div className="flex flex-col items-center justify-center px-4 md:px-10 min-w-[240px]">
            <div className="text-5xl mb-3">🏆</div>
            <p className="text-amber-400 text-xs font-bold tracking-[0.3em] uppercase mb-4">
              {campeon ? 'Campeón' : 'Gran Final'}
            </p>
            {hayFinal ? (
              <div className="w-full max-w-[240px]">
                <LlaveCard
                  llave={{
                    id: 'final',
                    parejaA: finalistaIzq,
                    parejaB: finalistaDer,
                    ganadorId: campeon?.id ?? null,
                    bye: false,
                  }}
                  jugable={!campeon}
                  onElegir={marcarGanadorFinal}
                />
              </div>
            ) : (
              <p className="text-slate-600 text-xs text-center max-w-[200px]">
                Cuando lleguen los dos finalistas, la llave se arma acá.
              </p>
            )}
          </div>

          <div className="flex items-stretch gap-6 md:gap-10 flex-row-reverse">
            {lados.derecha.rondas.map((ronda, idx) => (
              <RoundColumn
                key={ronda.id}
                nombre={nombreRonda(ronda)}
                llaves={ronda.llaves}
                jugable={!finalistaDer && idx === lados.derecha.rondas.length - 1}
                onElegir={(llaveId, ganadorId) => marcarGanador('derecha', llaveId, ganadorId)}
              />
            ))}
          </div>
        </div>

        {/* Paneles por lado: ronda completa + reenganches pendientes */}
        <div className="mt-10 grid md:grid-cols-2 gap-6">
          <PanelRonda
            titulo="Lado Izquierdo"
            lado="izquierda"
            ladoState={lados.izquierda}
            rondaCompleta={rondaCompletaIzq}
            onGenerarRonda={generarSiguienteRonda}
            onCancelarReenganche={cancelarReenganche}
          />
          <PanelRonda
            titulo="Lado Derecho"
            lado="derecha"
            ladoState={lados.derecha}
            rondaCompleta={rondaCompletaDer}
            onGenerarRonda={generarSiguienteRonda}
            onCancelarReenganche={cancelarReenganche}
          />
        </div>

        {/* Eliminados: lista ÚNICA, se puede re-enganchar hacia cualquiera de los dos lados */}
        <div className="mt-6 border-t border-slate-800 pt-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-red-400 uppercase text-sm tracking-wider">
              Parejas Eliminadas ({eliminados.length})
            </h2>
            {eliminados.length > 0 && (
              <button
                onClick={vaciarEliminados}
                className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-md uppercase font-bold"
              >
                Vaciar lista
              </button>
            )}
          </div>
          <ul className="flex flex-wrap gap-2">
            {eliminados.length === 0 && <li className="text-slate-600 text-sm">No hay parejas eliminadas.</li>}
            {eliminados.map((p) => {
              const usados = p.reengancheCount || 0;
              const puedeReenganchar = usados < 2;
              return (
                <li
                  key={p.id}
                  className="bg-slate-900 border border-slate-800 text-slate-300 text-sm px-3 py-1.5 rounded-full flex items-center gap-2"
                >
                  {p.nombre}
                  <span className="text-[9px] text-slate-600 uppercase">
                    ({p.origenLado === 'izquierda' ? 'Izq' : 'Der'})
                  </span>
                  {usados > 0 && <span className="text-[9px] text-slate-500 font-bold">({usados}/2)</span>}
                  {puedeReenganchar ? (
                    <span className="flex gap-1">
                      {disponibleParaLado('izquierda') && (
                        <button
                          onClick={() => seleccionarReenganche('izquierda', p)}
                          className="text-[9px] bg-amber-400 text-slate-950 font-bold uppercase px-2 py-0.5 rounded-full hover:bg-amber-300"
                        >
                          → Izquierda
                        </button>
                      )}
                      {disponibleParaLado('derecha') && (
                        <button
                          onClick={() => seleccionarReenganche('derecha', p)}
                          className="text-[9px] bg-amber-400 text-slate-950 font-bold uppercase px-2 py-0.5 rounded-full hover:bg-amber-300"
                        >
                          → Derecha
                        </button>
                      )}
                    </span>
                  ) : (
                    <span className="text-[9px] text-slate-600 uppercase font-bold">Sin reenganches</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

// ---------- Panel de un lado: ronda completa + reenganches asignados a él ----------

function PanelRonda({ titulo, lado, ladoState, rondaCompleta, onGenerarRonda, onCancelarReenganche }) {
  const { rondas, pendientesReenganche, finalista } = ladoState;
  const rondaActual = rondas[rondas.length - 1];
  const baseCount = rondaActual ? rondaActual.llaves.length : 0;
  const valido = reengancheValido(baseCount, pendientesReenganche.length);

  return (
    <div className="bg-slate-900/40 border border-slate-800 rounded-lg p-5">
      <h3 className="text-amber-400 font-bold uppercase text-sm tracking-wider mb-4">{titulo}</h3>

      {finalista && (
        <p className="text-cyan-300 text-sm">
          Finalista definido: <span className="font-bold">{finalista.nombre}</span>
        </p>
      )}

      {!finalista && rondaCompleta && (
        <div className="border border-amber-400/30 rounded-md p-4">
          <p className="text-slate-400 text-xs uppercase font-bold mb-2">Ronda completa</p>
          {pendientesReenganche.length > 0 && (
            <ul className="flex flex-wrap gap-2 mb-3">
              {pendientesReenganche.map((p) => (
                <li
                  key={p.id}
                  className="bg-cyan-400/10 border border-cyan-400/40 text-cyan-300 text-xs px-3 py-1 rounded-full flex items-center gap-2"
                >
                  {p.nombre}
                  <span className="text-[9px] uppercase font-bold opacity-70">{p.reengancheTipo}</span>
                  <button onClick={() => onCancelarReenganche(lado, p)} className="text-cyan-500 hover:text-red-400">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!valido && (
            <p className="text-red-400 text-xs mb-3">
              Avanzan {baseCount} parejas sin reenganche ({baseCount % 2 === 0 ? 'par' : 'impar'}). Necesitás una
              cantidad {baseCount % 2 === 0 ? 'PAR' : 'IMPAR'} de re-enganches para no generar un libre (tenés{' '}
              {pendientesReenganche.length}).
            </p>
          )}
          <button
            disabled={!valido}
            onClick={() => onGenerarRonda(lado)}
            className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide text-sm px-5 py-2.5 rounded-md
              disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
          >
            Generar Próxima Ronda
          </button>
        </div>
      )}

      {!finalista && !rondaCompleta && (
        <p className="text-slate-600 text-xs">Todavía hay partidos sin definir en este lado.</p>
      )}
    </div>
  );
}

// ---------- Columna de una ronda ----------

function RoundColumn({ nombre, llaves, jugable, onElegir }) {
  if (llaves.length === 0) return null;
  return (
    <div className="min-w-[220px] flex flex-col">
      <h2 className="text-amber-400 text-sm font-bold uppercase tracking-wider text-center border-b border-amber-400/30 pb-2 mb-4">
        {nombre}
      </h2>
      <div className="flex-1 flex flex-col justify-around gap-4">
        {llaves.map((llave) => (
          <LlaveCard
            key={llave.id}
            llave={llave}
            jugable={jugable}
            onElegir={(ganadorId) => onElegir(llave.id, ganadorId)}
          />
        ))}
      </div>
    </div>
  );
}

// ---------- Tarjeta de una llave ----------

function LlaveCard({ llave, jugable, onElegir }) {
  const { parejaA, parejaB, ganadorId, bye } = llave;

  if (bye) {
    return (
      <div className="border border-slate-800 bg-slate-900/50 rounded-md p-4">
        <p className="font-semibold text-slate-200">{parejaA.nombre}</p>
        <div className="flex items-center gap-2 mt-1">
          <p className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">Libre (bye)</p>
          {parejaA.reengancheTipo && (
            <p className="text-[10px] uppercase font-bold text-cyan-400 tracking-wider">{parejaA.reengancheTipo}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-md overflow-hidden">
      <FilaPareja
        pareja={parejaA}
        esGanadora={ganadorId === parejaA.id}
        decidido={!!ganadorId}
        jugable={jugable}
        onElegir={() => onElegir(parejaA.id)}
      />
      <div className="h-px bg-slate-800" />
      <FilaPareja
        pareja={parejaB}
        esGanadora={ganadorId === parejaB.id}
        decidido={!!ganadorId}
        jugable={jugable}
        onElegir={() => onElegir(parejaB.id)}
      />
    </div>
  );
}

function FilaPareja({ pareja, esGanadora, decidido, jugable, onElegir }) {
  const puedeElegir = jugable && !decidido;
  return (
    <button
      disabled={!puedeElegir}
      onClick={onElegir}
      className={`w-full text-left p-3 flex items-center justify-between transition
        ${esGanadora ? 'bg-amber-400/10' : ''}
        ${puedeElegir ? 'hover:bg-slate-800 cursor-pointer' : 'cursor-default'}
      `}
    >
      <span className="flex flex-col">
        <span className={esGanadora ? 'text-amber-400 font-bold' : decidido ? 'text-slate-600' : 'text-slate-200'}>
          {pareja.nombre}
        </span>
        {pareja.reengancheTipo && (
          <span className="text-[9px] uppercase font-bold text-cyan-400 tracking-wide">{pareja.reengancheTipo}</span>
        )}
      </span>
      {esGanadora && <span className="text-amber-400 text-xs">🏆</span>}
    </button>
  );
}
