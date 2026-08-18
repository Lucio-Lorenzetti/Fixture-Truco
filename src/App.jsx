import { useState, useEffect } from 'react';

// ---------- Utilidades ----------

let contadorId = 0;
const uid = () => `${Date.now()}_${contadorId++}`;

const normalizar = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');

// Arma la Ronda 1 a partir de las mesas asignadas manualmente en la inscripción.
// Cada mesa junta como máximo 2 parejas (se valida al inscribir). Como las
// mesas salen por sorteo, puede quedar más de una mesa con una sola pareja:
// esas parejas sueltas se cruzan ENTRE SÍ para que quede a lo sumo un libre
// en toda la ronda, en vez de repartir un bye por cada mesa incompleta.
function armarRondaUnoDesdeMesas(parejas) {
  const porMesa = new Map();
  parejas.forEach((p) => {
    const arr = porMesa.get(p.mesa) || [];
    arr.push(p);
    porMesa.set(p.mesa, arr);
  });

  const mesasOrdenadas = [...porMesa.keys()].sort((a, b) => a - b);
  const llaves = [];
  const sueltas = [];

  mesasOrdenadas.forEach((mesaNum) => {
    const [parejaA, parejaB] = porMesa.get(mesaNum);
    if (parejaB) {
      llaves.push({ id: uid(), parejaA, parejaB, ganadorId: null, bye: false, mesa: mesaNum });
    } else {
      sueltas.push({ pareja: parejaA, mesa: mesaNum });
    }
  });

  for (let i = 0; i < sueltas.length; i += 2) {
    const a = sueltas[i];
    const b = sueltas[i + 1];
    if (b) {
      llaves.push({
        id: uid(),
        parejaA: a.pareja,
        parejaB: b.pareja,
        ganadorId: null,
        bye: false,
        mesaA: a.mesa,
        mesaB: b.mesa,
      });
    } else {
      llaves.push({
        id: uid(),
        parejaA: { ...a.pareja, yaTuvoLibre: true },
        parejaB: null,
        ganadorId: a.pareja.id,
        bye: true,
        mesa: a.mesa,
      });
    }
  }

  return { id: uid(), numeroGlobal: 1, llaves };
}

// Empareja el pool RESPETANDO EL ORDEN recibido (sin sortear).
// Si el número de parejas es impar, alguien queda libre: se busca desde el
// final de la lista a la primera pareja que TODAVÍA no haya tenido un libre
// antes, para que nadie pase gratis dos veces.
function armarLlaves(pool, numeroGlobal) {
  if (pool.length % 2 === 0) {
    const llaves = [];
    for (let i = 0; i < pool.length; i += 2) {
      llaves.push({ id: uid(), parejaA: pool[i], parejaB: pool[i + 1], ganadorId: null, bye: false });
    }
    return { id: uid(), numeroGlobal, llaves };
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

  return { id: uid(), numeroGlobal, llaves };
}

function nombreRonda(ronda) {
  if (ronda.llaves.length === 1) return 'Semifinal';
  return `Ronda ${ronda.numeroGlobal}`;
}

function iniciarLado(pool, numeroGlobal) {
  if (pool.length <= 1) {
    return { rondas: [], pendientesReenganche: [], finalista: pool[0] ?? null };
  }
  const ronda1 = armarLlaves(pool, numeroGlobal);
  return { rondas: [ronda1], pendientesReenganche: [], finalista: null };
}

// Genera la siguiente ronda de Invictos (izquierda). Este lado nunca recibe
// reenganches nuevos, así que solo hace falta seguir con sus ganadores.
function generarRondaLado(ladoState, numeroGlobal) {
  const rondaActual = ladoState.rondas[ladoState.rondas.length - 1];
  const ganadores = rondaActual.llaves.map((l) =>
    l.bye ? l.parejaA : l.ganadorId === l.parejaA.id ? l.parejaA : l.parejaB
  );

  if (ganadores.length <= 1) {
    return { ...ladoState, finalista: ganadores[0] ?? null };
  }

  const ronda = armarLlaves(ganadores, numeroGlobal);
  return { ...ladoState, rondas: [...ladoState.rondas, ronda] };
}

// Avanza el lado de Reenganchados (derecha), que sí recibe entradas nuevas en
// cada ronda mientras la ventana de reenganche esté abierta. Si en algún
// momento queda una sola pareja y TODAVÍA pueden llegar más reenganchados,
// esa pareja se deja "esperando rival" en vez de declararla finalista de
// una: recién se declara finalista cuando ya no puede sumarse nadie más.
function avanzarDerecha(derecha, numeroGlobal, reengancheAbierto) {
  if (derecha.finalista) return derecha;

  const rondaActual = derecha.rondas[derecha.rondas.length - 1];
  const ganadores = rondaActual
    ? rondaActual.llaves.map((l) => (l.bye ? l.parejaA : l.ganadorId === l.parejaA.id ? l.parejaA : l.parejaB))
    : [];
  const pool = [...ganadores, ...derecha.pendientesReenganche];

  if (pool.length === 0) {
    return { ...derecha, pendientesReenganche: [] };
  }

  if (pool.length === 1) {
    if (reengancheAbierto) {
      return { ...derecha, pendientesReenganche: pool };
    }
    return { ...derecha, finalista: pool[0], pendientesReenganche: [] };
  }

  const ronda = armarLlaves(pool, numeroGlobal);
  return { ...derecha, rondas: [...derecha.rondas, ronda], pendientesReenganche: [] };
}

const LADO_INICIAL_VACIO = { rondas: [], pendientesReenganche: [], finalista: null };

const ESTADO_INICIAL = {
  fase: 'inscripcion', // 'inscripcion' | 'torneo'
  parejas: [], // [{id, nombre, mesa, yaTuvoLibre}] durante inscripción
  maxReenganches: 1, // hasta qué ronda (inclusive) se puede reenganchar
  rondaGlobal: 1,
  rondaUno: null, // { id, numeroGlobal: 1, llaves } — bracket armado con las mesas
  dividido: false, // true una vez que la Ronda 1 se dividió en Invictos / Reenganchados
  lados: { izquierda: { ...LADO_INICIAL_VACIO }, derecha: { ...LADO_INICIAL_VACIO } }, // izquierda = invictos, derecha = reenganchados
  eliminados: [], // lista ÚNICA y global: [{id, nombre, reengancheCount, origenLado}]
  final: { fase: 'primera' }, // 'primera' | 'revancha'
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

  const { fase, parejas, maxReenganches, rondaGlobal, rondaUno, dividido, lados, eliminados, final, campeon } = estado;

  useEffect(() => {
    localStorage.setItem('torneoTruco', JSON.stringify(estado));
  }, [estado]);

  const set = (patch) => setEstado((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));

  // ---------- Inscripción ----------

  const [nombre, setNombre] = useState('');
  const [mesa, setMesa] = useState('');
  const [errorNombre, setErrorNombre] = useState('');
  const [maxReenganchesInput, setMaxReenganchesInput] = useState(1);

  const agregarPareja = () => {
    const limpio = nombre.trim();
    const mesaNum = parseInt(mesa, 10);

    if (!limpio) return;
    if (!Number.isInteger(mesaNum) || mesaNum <= 0) {
      setErrorNombre('Ingresá un número de mesa válido.');
      return;
    }

    const yaExisteNombre = parejas.some((p) => normalizar(p.nombre) === normalizar(limpio));
    if (yaExisteNombre) {
      setErrorNombre(`Ya hay una pareja anotada como "${limpio}". Usá otro nombre.`);
      return;
    }

    const ocupacionMesa = parejas.filter((p) => p.mesa === mesaNum).length;
    if (ocupacionMesa >= 2) {
      setErrorNombre(`La mesa ${mesaNum} ya tiene 2 parejas asignadas. Elegí otra mesa.`);
      return;
    }

    setErrorNombre('');
    set((p) => ({
      parejas: [...p.parejas, { id: uid(), nombre: limpio, mesa: mesaNum, yaTuvoLibre: false }],
    }));
    setNombre('');
    setMesa('');
  };

  const quitarPareja = (id) => {
    set((p) => ({ parejas: p.parejas.filter((x) => x.id !== id) }));
  };

  const mesasCompletas = [...new Set(parejas.map((p) => p.mesa))]
    .filter((m) => parejas.filter((p) => p.mesa === m).length >= 2)
    .sort((a, b) => a - b);

  const iniciarTorneo = () => {
    if (parejas.length < 2) return;
    set({
      rondaUno: armarRondaUnoDesdeMesas(parejas),
      dividido: false,
      rondaGlobal: 1,
      lados: { izquierda: { ...LADO_INICIAL_VACIO }, derecha: { ...LADO_INICIAL_VACIO } },
      fase: 'torneo',
      parejas: [],
      eliminados: [],
      maxReenganches: Number.isInteger(maxReenganchesInput) ? maxReenganchesInput : 0,
      final: { fase: 'primera' },
      campeon: null,
    });
  };

  // ---------- Torneo: acciones ----------

  const marcarGanadorRondaUno = (llaveId, ganadorId) => {
    const llave = rondaUno.llaves.find((l) => l.id === llaveId);
    if (!llave || llave.ganadorId) return;
    const perdedor = llave.parejaA.id === ganadorId ? llave.parejaB : llave.parejaA;

    set((p) => ({
      rondaUno: {
        ...p.rondaUno,
        llaves: p.rondaUno.llaves.map((l) => (l.id === llaveId ? { ...l, ganadorId } : l)),
      },
      eliminados: perdedor ? [...p.eliminados, { ...perdedor, origenLado: 'mesa' }] : p.eliminados,
    }));
  };

  // Divide la Ronda 1 ya resuelta en dos brackets: Invictos (izquierda) con
  // los ganadores, y Reenganchados (derecha) que arranca vacío a la espera
  // de que el admin re-enganche a quien perdió.
  const dividirRondaUno = () => {
    const ganadores = rondaUno.llaves.map((l) =>
      l.bye ? l.parejaA : l.ganadorId === l.parejaA.id ? l.parejaA : l.parejaB
    );
    set((p) => {
      const reengancheAbiertoDespues = 2 <= p.maxReenganches;
      const derecha = avanzarDerecha(p.lados.derecha, 2, reengancheAbiertoDespues);
      return {
        lados: { izquierda: iniciarLado(ganadores, 2), derecha },
        dividido: true,
        rondaGlobal: 2,
      };
    });
  };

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

  // Re-engancha una pareja (de la mesa, de invictos o de reenganchados) hacia
  // el bracket de Reenganchados. Solo tiene sentido mientras la ronda actual
  // esté dentro del tope que fijó el administrador.
  const seleccionarReenganche = (pareja) => {
    const nuevoCount = (pareja.reengancheCount || 0) + 1;
    const actualizada = { ...pareja, reengancheCount: nuevoCount, reengancheTipo: `Reenganche #${nuevoCount}` };
    set((p) => ({
      eliminados: p.eliminados.filter((x) => x.id !== pareja.id),
      lados: {
        ...p.lados,
        derecha: {
          ...p.lados.derecha,
          pendientesReenganche: [...p.lados.derecha.pendientesReenganche, actualizada],
        },
      },
    }));
  };

  const cancelarReenganche = (pareja) => {
    const revertida = {
      ...pareja,
      reengancheCount: Math.max((pareja.reengancheCount || 1) - 1, 0),
      reengancheTipo: null,
    };
    set((p) => ({
      lados: {
        ...p.lados,
        derecha: {
          ...p.lados.derecha,
          pendientesReenganche: p.lados.derecha.pendientesReenganche.filter((x) => x.id !== pareja.id),
        },
      },
      eliminados: [...p.eliminados, revertida],
    }));
  };

  const vaciarEliminados = () => set({ eliminados: [] });

  // Avanza AMBOS lados a la vez a la próxima ronda global. Invictos siempre
  // sigue con sus ganadores; Reenganchados arranca (si tenía pendientes) o
  // sigue con los suyos.
  const avanzarRonda = () => {
    set((p) => {
      const nuevoNumero = p.rondaGlobal + 1;
      const reengancheAbiertoDespues = nuevoNumero <= p.maxReenganches;

      let izquierda = p.lados.izquierda;
      if (!izquierda.finalista) {
        izquierda = generarRondaLado(izquierda, nuevoNumero);
      }

      const derecha = avanzarDerecha(p.lados.derecha, nuevoNumero, reengancheAbiertoDespues);

      return { lados: { izquierda, derecha }, rondaGlobal: nuevoNumero };
    });
  };

  // Gran Final: si gana el invicto (izquierda), termina el torneo. Si gana el
  // reenganchado (derecha), el invicto tiene derecho a una revancha; esa
  // revancha define al campeón sin importar quién la gane.
  const marcarGanadorFinal = (ganadorId) => {
    if (campeon) return;
    set((p) => {
      const finIzq = p.lados.izquierda.finalista;
      const finDer = p.lados.derecha.finalista;
      if (p.final.fase === 'primera') {
        if (ganadorId === finIzq.id) return { campeon: finIzq };
        return { final: { fase: 'revancha' } };
      }
      return { campeon: ganadorId === finIzq.id ? finIzq : finDer };
    });
  };

  const declararCampeonSinFinal = () => set({ campeon: lados.izquierda.finalista });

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
              <input
                className={`w-28 bg-slate-900 border outline-none rounded-md p-3 text-white placeholder:text-slate-500
                  ${errorNombre ? 'border-red-500' : 'border-slate-700 focus:border-amber-400'}`}
                value={mesa}
                onChange={(e) => {
                  setMesa(e.target.value.replace(/[^0-9]/g, ''));
                  if (errorNombre) setErrorNombre('');
                }}
                placeholder="Mesa"
                inputMode="numeric"
              />
              <button className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold px-5 rounded-md transition">
                Agregar
              </button>
            </div>
          </form>
          {errorNombre && <p className="text-red-400 text-xs mb-4">{errorNombre}</p>}
          {!errorNombre && <div className="mb-4" />}

          {mesasCompletas.length > 0 && (
            <p className="text-slate-500 text-xs mb-4">
              Mesas completas (2/2): {mesasCompletas.join(', ')}
            </p>
          )}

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
                  <span className="text-slate-500 text-xs ml-2">(Mesa {p.mesa})</span>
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

          <div className="mb-8 border border-slate-800 rounded-md p-4 bg-slate-900/40">
            <label className="block text-slate-400 text-sm font-bold uppercase tracking-wider mb-2">
              Reenganches máximos (hasta qué ronda, inclusive)
            </label>
            <input
              type="number"
              min="0"
              value={maxReenganchesInput}
              onChange={(e) => setMaxReenganchesInput(Math.max(0, parseInt(e.target.value, 10) || 0))}
              className="w-32 bg-slate-900 border border-slate-700 focus:border-amber-400 outline-none rounded-md p-2 text-white"
            />
            <p className="text-slate-600 text-xs mt-2">
              Ej: si ponés 3, se puede reenganchar hasta la ronda 3 inclusive. Desde la ronda 4 nadie puede reengancharse más.
            </p>
          </div>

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

  // ---------- Render: Torneo ----------

  const finalistaIzq = lados.izquierda.finalista;
  const finalistaDer = lados.derecha.finalista;
  const hayFinal = !!(finalistaIzq && finalistaDer);

  const rondaUnoCompleta = rondaUno.llaves.every((l) => l.ganadorId);

  const rondaActualIzq = lados.izquierda.rondas[lados.izquierda.rondas.length - 1];
  const rondaActualDer = lados.derecha.rondas[lados.derecha.rondas.length - 1];
  const izqLista = !!finalistaIzq || (rondaActualIzq ? rondaActualIzq.llaves.every((l) => l.ganadorId) : true);
  const derLista = !!finalistaDer || (rondaActualDer ? rondaActualDer.llaves.every((l) => l.ganadorId) : true);
  const puedeAvanzar = dividido && !hayFinal && !campeon && izqLista && derLista;

  const reengancheAbierto = rondaGlobal <= maxReenganches;

  const nadieSeVaAReenganchar =
    dividido &&
    !campeon &&
    !!finalistaIzq &&
    !finalistaDer &&
    lados.derecha.rondas.length === 0 &&
    lados.derecha.pendientesReenganche.length === 0 &&
    !reengancheAbierto;

  const origenLabel = { mesa: 'Mesa', izquierda: 'Invictos', derecha: 'Reenganchados' };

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

        {nadieSeVaAReenganchar && (
          <div className="mb-10 border border-amber-400/30 rounded-lg p-6 text-center bg-slate-900/40">
            <p className="text-slate-300 text-sm mb-3">
              Nadie se reenganchó y ya se cerró la ventana de reenganches. {finalistaIzq.nombre} queda como único
              finalista.
            </p>
            <button
              onClick={declararCampeonSinFinal}
              className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide text-sm px-6 py-3 rounded-md"
            >
              Declarar Campeón
            </button>
          </div>
        )}

        {/* Bracket: Ronda 1 (mesas) + Invictos + Final + Reenganchados */}
        <div className="flex justify-center items-stretch gap-6 md:gap-10 overflow-x-auto pb-6">
          <RoundColumn
            nombre="Ronda 1 (Mesas)"
            llaves={rondaUno.llaves}
            jugable={!dividido}
            onElegir={marcarGanadorRondaUno}
          />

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
                {final.fase === 'revancha' && !campeon && (
                  <p className="text-cyan-300 text-xs mb-3 text-center">
                    {finalistaDer.nombre} ganó el primer partido. ¡Va la revancha, partido decisivo!
                  </p>
                )}
                <LlaveCard
                  llave={{
                    id: `final-${final.fase}`,
                    parejaA: finalistaIzq,
                    parejaB: finalistaDer,
                    ganadorId: campeon?.id ?? (final.fase === 'primera' ? null : null),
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

        {/* Control de avance: dividir Ronda 1, o generar próxima ronda global */}
        {!dividido && (
          <div className="mt-6 flex flex-col items-center gap-2">
            {!rondaUnoCompleta && <p className="text-slate-600 text-xs">Definí todos los partidos de la Ronda 1.</p>}
            <button
              disabled={!rondaUnoCompleta}
              onClick={dividirRondaUno}
              className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide text-sm px-6 py-3 rounded-md
                disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
            >
              Dividir en Invictos y Reenganchados
            </button>
          </div>
        )}

        {dividido && !hayFinal && !campeon && (
          <div className="mt-6 flex flex-col items-center gap-2">
            {!puedeAvanzar && <p className="text-slate-600 text-xs">Definí todos los partidos de la ronda actual.</p>}
            <button
              disabled={!puedeAvanzar}
              onClick={avanzarRonda}
              className="bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wide text-sm px-6 py-3 rounded-md
                disabled:bg-slate-800 disabled:text-slate-600 disabled:cursor-not-allowed"
            >
              Generar Próxima Ronda (Ronda {rondaGlobal + 1})
            </button>
          </div>
        )}

        {/* Estado por lado + reenganches en espera de arrancar/cruzarse */}
        {dividido && (
          <div className="mt-10 grid md:grid-cols-2 gap-6">
            <PanelLado titulo="Invictos" ladoState={lados.izquierda} />
            <PanelLado titulo="Reenganchados" ladoState={lados.derecha} onCancelarReenganche={cancelarReenganche} />
          </div>
        )}

        {/* Eliminados: lista ÚNICA, se re-enganchan hacia el bracket de Reenganchados */}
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
          {!reengancheAbierto && (
            <p className="text-slate-600 text-xs mb-3">
              Ventana de reenganches cerrada (tope: ronda {maxReenganches}).
            </p>
          )}
          <ul className="flex flex-wrap gap-2">
            {eliminados.length === 0 && <li className="text-slate-600 text-sm">No hay parejas eliminadas.</li>}
            {eliminados.map((p) => (
              <li
                key={p.id}
                className="bg-slate-900 border border-slate-800 text-slate-300 text-sm px-3 py-1.5 rounded-full flex items-center gap-2"
              >
                {p.nombre}
                <span className="text-[9px] text-slate-600 uppercase">({origenLabel[p.origenLado]})</span>
                {p.reengancheCount > 0 && (
                  <span className="text-[9px] text-slate-500 font-bold">(x{p.reengancheCount})</span>
                )}
                {!campeon && reengancheAbierto ? (
                  <button
                    onClick={() => seleccionarReenganche(p)}
                    className="text-[9px] bg-amber-400 text-slate-950 font-bold uppercase px-2 py-0.5 rounded-full hover:bg-amber-300"
                  >
                    Reenganchar
                  </button>
                ) : (
                  <span className="text-[9px] text-slate-600 uppercase font-bold">Eliminado</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

// ---------- Panel de estado de un lado (invictos / reenganchados) ----------

function PanelLado({ titulo, ladoState, onCancelarReenganche }) {
  const { rondas, pendientesReenganche, finalista } = ladoState;
  const rondaActual = rondas[rondas.length - 1];
  const completa = rondaActual ? rondaActual.llaves.every((l) => l.ganadorId) : true;

  return (
    <div className="bg-slate-900/40 border border-slate-800 rounded-lg p-5">
      <h3 className="text-amber-400 font-bold uppercase text-sm tracking-wider mb-4">{titulo}</h3>

      {finalista ? (
        <p className="text-cyan-300 text-sm">
          Finalista definido: <span className="font-bold">{finalista.nombre}</span>
        </p>
      ) : pendientesReenganche.length === 1 && (rondas.length === 0 || completa) ? (
        <p className="text-slate-500 text-xs mb-2">Esperando que se sume otra pareja reenganchada para cruzar.</p>
      ) : (
        <p className="text-slate-500 text-xs mb-2">
          {rondas.length === 0 ? 'Todavía no arrancó este lado.' : completa ? 'Ronda completa.' : 'Hay partidos sin definir.'}
        </p>
      )}

      {!finalista && pendientesReenganche.length > 0 && (
        <ul className="flex flex-wrap gap-2 mt-2">
          {pendientesReenganche.map((p) => (
            <li
              key={p.id}
              className="bg-cyan-400/10 border border-cyan-400/40 text-cyan-300 text-xs px-3 py-1 rounded-full flex items-center gap-2"
            >
              {p.nombre}
              <span className="text-[9px] uppercase font-bold opacity-70">{p.reengancheTipo}</span>
              {onCancelarReenganche && (
                <button onClick={() => onCancelarReenganche(p)} className="text-cyan-500 hover:text-red-400">
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- Columna de una ronda ----------

function RoundColumn({ nombre, llaves, jugable, onElegir }) {
  if (!llaves || llaves.length === 0) return null;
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
  const { parejaA, parejaB, ganadorId, bye, mesa, mesaA, mesaB } = llave;
  const mesaLabel = mesa ? `Mesa ${mesa}` : null;
  const carteCruce = mesaA && mesaB ? `Se juntaron las parejas de la mesa ${mesaA} y la mesa ${mesaB}` : null;

  if (bye) {
    return (
      <div className="border border-slate-800 bg-slate-900/50 rounded-md p-4">
        <p className="font-semibold text-slate-200">{parejaA.nombre}</p>
        <div className="flex items-center gap-2 mt-1">
          <p className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">Libre (bye)</p>
          {mesaLabel && <p className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">{mesaLabel}</p>}
          {parejaA.reengancheTipo && (
            <p className="text-[10px] uppercase font-bold text-cyan-400 tracking-wider">{parejaA.reengancheTipo}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="border border-slate-800 bg-slate-900/50 rounded-md overflow-hidden">
      {mesaLabel && <p className="text-[9px] uppercase font-bold text-slate-500 tracking-wider px-3 pt-2">{mesaLabel}</p>}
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
      {carteCruce && (
        <p className="text-sm font-bold text-cyan-300 bg-cyan-400/10 border-t border-cyan-400/30 px-3 py-2 text-center">
          {carteCruce}
        </p>
      )}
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
