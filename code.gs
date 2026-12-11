
/************************************************************
 * SISTEMA DE AGENDAMENTO - ESCOLA EMÍLIA CABRAL
 * Integração com Google Agenda usando CalendarApp.
 ************************************************************/

const CONFIG = {
  NOME_ESCOLA: "Escola Emília Cabral",

  // COLE AQUI O ID DO CALENDÁRIO QUE RECEBE AS RESERVAS.
  CALENDAR_ID: "COLE_AQUI_O_ID_DA_AGENDA",

  // ACESSO ADMINISTRATIVO
  USUARIO_ADMIN: "iv.ecm",
  SENHA_ADMIN: "12345",

  // HORÁRIOS DA SALA - EXEMPLO EDITÁVEL
  HORA_ABERTURA: "07:00",
  HORA_FECHAMENTO: "17:00",

  // Duração fixa de cada reserva, em minutos.
  DURACAO_RESERVA: 50,

  // 0 = domingo, 1 = segunda, ... 6 = sábado.
  DIAS_FUNCIONAMENTO: [1, 2, 3, 4, 5],

  FUSO_HORARIO: "America/Sao_Paulo",
  MARCADOR: "[ECM]"
};

/**
 * Abre o site.
 */
function doGet() {
  return HtmlService
    .createHtmlOutputFromFile("Index")
    .setTitle("Sistema de Agendamento - Escola Emília Cabral")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

/**
 * Consulta os horários disponíveis para uma data.
 */
function getAvailableSlots(dataString) {
  try {
    verificarConfiguracao();

    const data = converterData(dataString);

    if (!CONFIG.DIAS_FUNCIONAMENTO.includes(data.getDay())) {
      return {
        success: true,
        slots: [],
        message: "A sala não funciona neste dia."
      };
    }

    const calendario = obterCalendario();
    const inicioDia = new Date(
      data.getFullYear(), data.getMonth(), data.getDate(), 0, 0, 0
    );
    const fimDia = new Date(
      data.getFullYear(), data.getMonth(), data.getDate() + 1, 0, 0, 0
    );

    const eventos = calendario.getEvents(inicioDia, fimDia);
    const horarios = gerarHorarios();

    const resultado = horarios.map(horario => {
      const inicio = combinarDataHorario(data, horario.inicio);
      const fim = new Date(
        inicio.getTime() + CONFIG.DURACAO_RESERVA * 60000
      );

      const ocupado = eventos.some(evento =>
        evento.getStartTime() < fim &&
        evento.getEndTime() > inicio
      );

      return {
        start: horario.inicio,
        end: horario.fim,
        available: !ocupado
      };
    });

    return { success: true, slots: resultado };

  } catch (erro) {
    return {
      success: false,
      message: erro.message,
      slots: []
    };
  }
}

/**
 * Cria uma reserva no Google Agenda.
 */
function createBooking(dados) {
  const bloqueio = LockService.getScriptLock();
  bloqueio.waitLock(20000);

  try {
    verificarConfiguracao();

    if (!dados || !String(dados.teacher || "").trim()) {
      throw new Error("Informe o nome do professor.");
    }

    if (!String(dados.className || "").trim()) {
      throw new Error("Selecione uma turma.");
    }

    const data = converterData(dados.date);

    if (!CONFIG.DIAS_FUNCIONAMENTO.includes(data.getDay())) {
      throw new Error("A sala não funciona nesta data.");
    }

    const horario = gerarHorarios().find(
      item => item.inicio === dados.start
    );

    if (!horario) {
      throw new Error("Horário inválido. Atualize a página.");
    }

    const inicio = combinarDataHorario(data, horario.inicio);
    const fim = new Date(
      inicio.getTime() + CONFIG.DURACAO_RESERVA * 60000
    );

    const calendario = obterCalendario();

    // Verifica novamente se o horário continua livre.
    const conflitos = calendario.getEvents(inicio, fim).filter(evento =>
      evento.getStartTime() < fim &&
      evento.getEndTime() > inicio
    );

    if (conflitos.length > 0) {
      throw new Error(
        "Este horário acabou de ser reservado. Escolha outro."
      );
    }

    const professor = String(dados.teacher).trim().slice(0, 100);
    const turma = String(dados.className).trim().slice(0, 60);

    const evento = calendario.createEvent(
      CONFIG.MARCADOR + " Sala de Informática - " + professor,
      inicio,
      fim,
      {
        description:
          "Reserva realizada pelo Sistema de Agendamento da Escola Emília Cabral.\n" +
          "Professor: " + professor + "\n" +
          "Turma: " + turma
      }
    );

    evento.setColor(CalendarApp.EventColor.GREEN);

    return {
      success: true,
      message: "Agendamento realizado com sucesso!"
    };

  } catch (erro) {
    return {
      success: false,
      message: erro.message
    };

  } finally {
    bloqueio.releaseLock();
  }
}

/**
 * Lista os eventos de uma data para os professores.
 */
function getPublicBookings(dataString) {
  try {
    verificarConfiguracao();

    const data = converterData(dataString);
    const inicio = new Date(
      data.getFullYear(), data.getMonth(), data.getDate(), 0, 0, 0
    );
    const fim = new Date(
      data.getFullYear(), data.getMonth(), data.getDate() + 1, 0, 0, 0
    );

    const eventos = obterCalendario().getEvents(inicio, fim);

    const reservas = eventos.map(evento => ({
      title: evento.getTitle(),
      start: Utilities.formatDate(
        evento.getStartTime(),
        CONFIG.FUSO_HORARIO,
        "HH:mm"
      ),
      end: Utilities.formatDate(
        evento.getEndTime(),
        CONFIG.FUSO_HORARIO,
        "HH:mm"
      ),
      description: evento.getDescription() || ""
    }));

    reservas.sort((a, b) => a.start.localeCompare(b.start));

    return {
      success: true,
      bookings: reservas
    };

  } catch (erro) {
    return {
      success: false,
      message: erro.message,
      bookings: []
    };
  }
}

/**
 * Valida o login administrativo.
 */
function adminLogin(usuario, senha) {
  if (
    String(usuario || "") !== CONFIG.USUARIO_ADMIN ||
    String(senha || "") !== CONFIG.SENHA_ADMIN
  ) {
    return {
      success: false,
      message: "Usuário ou senha incorretos."
    };
  }

  const token = Utilities.getUuid();

  CacheService.getScriptCache().put(
    "admin_" + token,
    "autorizado",
    21600
  );

  return {
    success: true,
    token: token
  };
}

/**
 * Dados da dashboard administrativa.
 */
function getAdminDashboard(token) {
  if (!token ||
      CacheService.getScriptCache().get("admin_" + token) !== "autorizado") {
    return {
      success: false,
      message: "Sessão expirada. Entre novamente."
    };
  }

  try {
    verificarConfiguracao();

    const hoje = new Date();
    const inicio = new Date(
      hoje.getFullYear(), hoje.getMonth(), hoje.getDate()
    );
    const fim = new Date(inicio);
    fim.setDate(fim.getDate() + 31);

    const eventos = obterCalendario().getEvents(inicio, fim);

    const reservas = eventos.map(evento => ({
      title: evento.getTitle(),
      start: Utilities.formatDate(
        evento.getStartTime(),
        CONFIG.FUSO_HORARIO,
        "dd/MM/yyyy HH:mm"
      ),
      end: Utilities.formatDate(
        evento.getEndTime(),
        CONFIG.FUSO_HORARIO,
        "HH:mm"
      ),
      dateKey: Utilities.formatDate(
        evento.getStartTime(),
        CONFIG.FUSO_HORARIO,
        "yyyy-MM-dd"
      ),
      description: evento.getDescription() || ""
    }));

    reservas.sort((a, b) =>
      a.dateKey.localeCompare(b.dateKey) ||
      a.start.localeCompare(b.start)
    );

    const hojeKey = Utilities.formatDate(
      hoje, CONFIG.FUSO_HORARIO, "yyyy-MM-dd"
    );

    const totalHoje = reservas.filter(
      reserva => reserva.dateKey === hojeKey
    ).length;

    const professores = new Set();

    reservas.forEach(reserva => {
      const correspondencia = reserva.description.match(
        /Professor:\s*(.+)/
      );

      if (correspondencia) {
        professores.add(correspondencia[1].trim());
      }
    });

    return {
      success: true,
      total: reservas.length,
      today: totalHoje,
      teachers: professores.size,
      upcoming: reservas.slice(0, 30)
    };

  } catch (erro) {
    return {
      success: false,
      message: erro.message
    };
  }
}

/************************************************************
 * FUNÇÕES AUXILIARES
 ************************************************************/

function obterCalendario() {
  const calendario = CalendarApp.getCalendarById(
    CONFIG.CALENDAR_ID
  );

  if (!calendario) {
    throw new Error(
      "Calendário não encontrado. Confira o ID e as permissões."
    );
  }

  return calendario;
}

function verificarConfiguracao() {
  if (
    !CONFIG.CALENDAR_ID ||
    CONFIG.CALENDAR_ID === "COLE_AQUI_O_ID_DA_AGENDA"
  ) {
    throw new Error(
      "Configure o ID do Google Agenda no arquivo Code.gs."
    );
  }
}

function converterData(valor) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(
    String(valor || "")
  );

  if (!partes) {
    throw new Error("Data inválida.");
  }

  const data = new Date(
    Number(partes[1]),
    Number(partes[2]) - 1,
    Number(partes[3])
  );

  if (
    data.getFullYear() !== Number(partes[1]) ||
    data.getMonth() !== Number(partes[2]) - 1 ||
    data.getDate() !== Number(partes[3])
  ) {
    throw new Error("Data inválida.");
  }

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  if (data < hoje) {
    throw new Error("Não é possível reservar uma data passada.");
  }

  return data;
}

function gerarHorarios() {
  const [horaInicio, minutoInicio] =
    CONFIG.HORA_ABERTURA.split(":").map(Number);

  const [horaFim, minutoFim] =
    CONFIG.HORA_FECHAMENTO.split(":").map(Number);

  const abertura = horaInicio * 60 + minutoInicio;
  const fechamento = horaFim * 60 + minutoFim;

  const horarios = [];

  for (
    let minuto = abertura;
    minuto + CONFIG.DURACAO_RESERVA <= fechamento;
    minuto += CONFIG.DURACAO_RESERVA
  ) {
    horarios.push({
      inicio: minutosParaHora(minuto),
      fim: minutosParaHora(minuto + CONFIG.DURACAO_RESERVA)
    });
  }

  return horarios;
}

function minutosParaHora(minutos) {
  return (
    String(Math.floor(minutos / 60)).padStart(2, "0") +
    ":" +
    String(minutos % 60).padStart(2, "0")
  );
}

function combinarDataHorario(data, horario) {
  const [hora, minuto] = horario.split(":").map(Number);

  return new Date(
    data.getFullYear(),
    data.getMonth(),
    data.getDate(),
    hora,
    minuto,
    0
  );
}
