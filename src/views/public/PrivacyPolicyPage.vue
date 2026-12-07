<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { RouterLink } from 'vue-router'

const lastUpdated = '7 de diciembre de 2026'

const companyInfo = {
  name: 'Control Total & P. H.',
  nit: 'NIT 900.000.000-0',
  email: 'gerencia@gerenciatotal.co',
  phone: '+57 320 872 2195',
  address: 'Cra. 80 #11 A-51, Local P-329, Cali, Valle del Cauca, Colombia',
  website: 'https://controltotalyph.com',
}

const showBackToTop = ref(false)

const handleScroll = () => {
  showBackToTop.value = window.scrollY > 300
}

const scrollToTop = () => {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

onMounted(() => {
  document.title = 'Política de Privacidad | Control Total & P. H.'
  window.scrollTo(0, 0)
  window.addEventListener('scroll', handleScroll)
  return () => window.removeEventListener('scroll', handleScroll)
})
</script>

<template>
  <div class="bg-[#0a0a0a] text-gray-200 min-h-screen font-sans selection:bg-brand-red selection:text-white relative">
    <!-- BOTÓN VOLVER ARRIBA -->
    <transition name="fade">
      <button
        v-if="showBackToTop"
        @click="scrollToTop"
        class="fixed bottom-8 right-6 z-50 w-12 h-12 rounded-full bg-brand-red/80 backdrop-blur-sm text-white flex items-center justify-center shadow-lg hover:bg-brand-red transition-all transform hover:-translate-y-1"
        aria-label="Volver arriba"
      >
        <i class="fas fa-arrow-up"></i>
      </button>
    </transition>

    <!-- HEADER / HERO -->
    <header class="relative py-16 md:py-24 border-b border-white/10 bg-gradient-to-b from-black via-[#111] to-[#0a0a0a] overflow-hidden">
      <div class="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[300px] bg-brand-red/10 rounded-full blur-[120px] pointer-events-none"></div>

      <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 text-center">
        <RouterLink
          to="/"
          class="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-brand-red mb-6 transition-colors"
        >
          <i class="fas fa-arrow-left"></i> Volver al Inicio
        </RouterLink>

        <h1 class="text-4xl md:text-6xl font-extrabold text-white tracking-tight mb-4">
          Política de <span class="text-transparent bg-clip-text bg-gradient-to-r from-[#d60000] to-[#ef4444]">Privacidad</span>
        </h1>
        <p class="text-gray-400 text-sm md:text-base max-w-2xl mx-auto">
          Tratamiento, Protección de Datos Personales y Cumplimiento de la Ley 1581 de 2012 (Habeas Data)
        </p>
        <div class="mt-4 text-xs text-gray-500">
          Última actualización: {{ lastUpdated }}
        </div>
      </div>
    </header>

    <!-- CONTENIDO PRINCIPAL -->
    <main class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-12">
      <!-- 1. IDENTIFICACIÓN -->
      <section class="bg-[#151515] border border-white/10 rounded-2xl p-6 md:p-8 shadow-xl">
        <h2 class="text-2xl font-bold text-white mb-4 flex items-center gap-3">
          <i class="fas fa-building text-brand-red"></i>
          1. Identificación del Responsable del Tratamiento
        </h2>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed mb-6">
          En cumplimiento de la Ley Estatutaria 1581 de 2012 de Colombia, su Decreto Reglamentario 1377 de 2013 y demás normas concordantes, la sociedad <strong class="text-white">{{ companyInfo.name }}</strong> informa a los usuarios, clientes, proveedores y colaboradores la presente política institucional para el tratamiento y protección de sus datos personales.
        </p>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm bg-black/40 p-4 rounded-xl border border-white/5">
          <div>
            <span class="text-gray-500 block text-xs font-semibold uppercase">Razón Social</span>
            <span class="text-white font-medium">{{ companyInfo.name }}</span>
          </div>
          <div>
            <span class="text-gray-500 block text-xs font-semibold uppercase">Dirección Física</span>
            <span class="text-white font-medium">{{ companyInfo.address }}</span>
          </div>
          <div>
            <span class="text-gray-500 block text-xs font-semibold uppercase">Correo Electrónico Oficial</span>
            <a :href="`mailto:${companyInfo.email}`" class="text-brand-red hover:underline font-medium">{{ companyInfo.email }}</a>
          </div>
          <div>
            <span class="text-gray-500 block text-xs font-semibold uppercase">Línea Telefónica</span>
            <span class="text-white font-medium">{{ companyInfo.phone }}</span>
          </div>
        </div>
      </section>

      <!-- 2. MARCO LEGAL -->
      <section class="space-y-4">
        <h2 class="text-2xl font-bold text-white flex items-center gap-3">
          <i class="fas fa-gavel text-brand-red"></i>
          2. Marco Legal y Alcance
        </h2>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          Esta Política se aplica a toda la información personal recopilada a través del sitio web <a :href="companyInfo.website" target="_blank" class="text-brand-red hover:underline">{{ companyInfo.website }}</a>, formularios de contacto, cotizaciones de fumigación y manejo integral de plagas (MIP), aplicaciones cliente, registros de inspección, comunicaciones por WhatsApp o correo electrónico, y contratos de prestación de servicios.
        </p>
      </section>

      <!-- 3. DATOS QUE RECOLECTAMOS -->
      <section class="space-y-4">
        <h2 class="text-2xl font-bold text-white flex items-center gap-3">
          <i class="fas fa-database text-brand-red"></i>
          3. Datos Personales que Recolectamos
        </h2>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          Dependiendo de la interacción del usuario con nuestro portal o servicios, podemos solicitar y almacenar los siguientes datos:
        </p>
        <ul class="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
          <li class="bg-[#151515] p-3 rounded-lg border border-white/5 flex items-start gap-2">
            <i class="fas fa-check text-green-500 mt-1"></i>
            <span><strong>Datos Identificativos:</strong> Nombre, apellidos, número de identificación (C.C./NIT).</span>
          </li>
          <li class="bg-[#151515] p-3 rounded-lg border border-white/5 flex items-start gap-2">
            <i class="fas fa-check text-green-500 mt-1"></i>
            <span><strong>Datos de Contacto:</strong> Correo electrónico, teléfono móvil, dirección física de la propiedad o sede.</span>
          </li>
          <li class="bg-[#151515] p-3 rounded-lg border border-white/5 flex items-start gap-2">
            <i class="fas fa-check text-green-500 mt-1"></i>
            <span><strong>Datos del Servicio:</strong> Historial de visitas técnicas, tipo de inmueble, plagas a controlar e inspecciones sanitarias.</span>
          </li>
          <li class="bg-[#151515] p-3 rounded-lg border border-white/5 flex items-start gap-2">
            <i class="fas fa-check text-green-500 mt-1"></i>
            <span><strong>Datos Técnicos/Navegación:</strong> Dirección IP, tipo de dispositivo, cookies y estadísticas de uso web.</span>
          </li>
        </ul>
      </section>

      <!-- 4. FINALIDAD -->
      <section class="space-y-4">
        <h2 class="text-2xl font-bold text-white flex items-center gap-3">
          <i class="fas fa-bullseye text-brand-red"></i>
          4. Finalidad del Tratamiento de los Datos
        </h2>
        <div class="space-y-3 text-sm text-gray-300">
          <div class="bg-[#151515] p-4 rounded-xl border border-white/5">
            <strong class="text-white block mb-1">A. Prestación y Programación de Servicios:</strong>
            Agendar inspecciones, visitas técnicas de fumigación, asignación de técnicos fumigadores, emisión de certificados de control de plagas y soporte técnico.
          </div>
          <div class="bg-[#151515] p-4 rounded-xl border border-white/5">
            <strong class="text-white block mb-1">B. Gestión Comercial y Facturación:</strong>
            Envío de cotizaciones, cobranza, facturación electrónica y comunicación de vencimientos o renovaciones de certificados de saneamiento.
          </div>
          <div class="bg-[#151515] p-4 rounded-xl border border-white/5">
            <strong class="text-white block mb-1">C. Cumplimiento Normativo:</strong>
            Reportes exigidos por autoridades sanitarias (Secretaría de Salud de Cali y del Valle del Cauca), auditorías de inocuidad y archivo contable.
          </div>
        </div>
      </section>

      <!-- 5. DATOS DE GOOGLE Y DESTINATARIOS -->
      <section class="space-y-4">
        <h2 class="text-2xl font-bold text-white flex items-center gap-3">
          <i class="fab fa-google text-brand-red"></i>
          5. Datos de Google, Uso de APIs y Compartición
        </h2>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          SISFUMI permite que los usuarios autorizados conecten voluntariamente su cuenta de Google para sincronizar visitas técnicas. En ese proceso podemos tratar el nombre, correo electrónico y foto de perfil básicos, así como la información necesaria de Google Calendar (eventos, fechas, horarios, asistentes, títulos, ubicación y notas de las visitas) y Gmail para enviar notificaciones relacionadas con los servicios programados.
        </p>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          Los datos de Google se comparten, transfieren o divulgan únicamente con los siguientes destinatarios y para las finalidades descritas:
        </p>
        <ul class="list-disc list-inside space-y-2 text-sm text-gray-300 leading-relaxed">
          <li><strong>Google:</strong> Google procesa estos datos para proporcionar Google Calendar, Gmail, Google Identity Services, Firebase y Google Cloud Platform, que son los servicios tecnológicos utilizados para autenticar la cuenta, sincronizar calendarios, enviar correos y alojar de forma segura la aplicación y sus datos.</li>
          <li><strong>Personal autorizado de {{ companyInfo.name }}:</strong> administradores, jefes y coordinadores que necesitan gestionar clientes, visitas y agenda dentro de SISFUMI.</li>
          <li><strong>Destinatarios de las visitas:</strong> técnicos fumigadores y clientes cuyos correos sean incluidos en una visita, únicamente para enviar la invitación de calendario o la notificación con los datos necesarios del servicio.</li>
          <li><strong>Autoridades competentes:</strong> cuando exista una obligación legal, una orden judicial o sea necesario proteger los derechos y la seguridad de la empresa, los usuarios o terceros.</li>
        </ul>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          No vendemos los datos de Google ni los utilizamos para publicidad personalizada. No compartimos datos de Google con terceros distintos de los destinatarios anteriores. El acceso se limita a lo necesario para prestar las funciones solicitadas por el usuario y los tokens de acceso se almacenan en Firebase con controles de seguridad y acceso restringido. El usuario puede desconectar su cuenta desde SISFUMI; al hacerlo, dejamos de sincronizarla y eliminamos las credenciales almacenadas, sin perjuicio de los datos que debamos conservar por obligación legal o de los eventos y correos que ya hayan sido enviados a sus destinatarios.
        </p>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          El tratamiento de los datos de Google cumple las restricciones de uso limitado de Google API Services: no utilizamos los datos para transferirlos a terceros para publicidad, venderlos, determinar la solvencia, ni para crear bases de datos de contactos independientes de las funciones autorizadas por el usuario.
        </p>
      </section>

      <!-- 6. SEGURIDAD DE LOS DATOS DE GOOGLE -->
      <section class="bg-[#151515] border border-white/10 rounded-2xl p-6 md:p-8 space-y-4">
        <h2 class="text-2xl font-bold text-white flex items-center gap-3">
          <i class="fas fa-shield-alt text-brand-red"></i>
          6. Medidas de Protección de los Datos de Google
        </h2>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          Existen procedimientos de seguridad para proteger la confidencialidad, integridad y disponibilidad de los datos de Google tratados por SISFUMI. Aplicamos controles técnicos y administrativos adicionales a las medidas de seguridad proporcionadas por Google y Firebase.
        </p>
        <ul class="list-disc list-inside space-y-2 text-sm text-gray-300 leading-relaxed">
          <li><strong>Cifrado:</strong> utilizamos HTTPS/TLS para proteger los datos durante la transmisión entre el navegador, SISFUMI y nuestros servicios. Las credenciales OAuth y los datos almacenados se mantienen en los servicios de Google Cloud/Firebase con los mecanismos de cifrado y protección de esos servicios.</li>
          <li><strong>Acceso restringido:</strong> el acceso a los datos de Google y a las credenciales de integración se limita al personal autorizado y a las funciones técnicas que lo necesitan para prestar la funcionalidad solicitada. Las reglas de seguridad de Firestore verifican la autenticación, el usuario propietario y el rol antes de permitir el acceso.</li>
          <li><strong>Principio de mínimo privilegio:</strong> solicitamos únicamente los permisos de Google necesarios para sincronizar Google Calendar, consultar el perfil básico y enviar las notificaciones autorizadas mediante Gmail. El código de autorización se canjea en el backend y no se solicita al usuario que entregue sus credenciales a SISFUMI.</li>
          <li><strong>Supervisión y respuesta:</strong> mantenemos controles de registro y revisión de accesos, y aplicamos procedimientos para investigar, contener y corregir accesos no autorizados, pérdida o divulgación de información. Cuando corresponda, notificaremos al titular y a las autoridades competentes conforme a la ley.</li>
          <li><strong>Conservación y eliminación:</strong> conservamos los datos de Google solo durante el tiempo necesario para las finalidades informadas o mientras exista una obligación legal. Cuando el usuario desconecta Google, revocamos la integración, eliminamos las credenciales almacenadas y dejamos de realizar nuevas sincronizaciones, salvo la información que debamos conservar por ley.</li>
        </ul>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          Aunque aplicamos medidas razonables y apropiadas, ningún sistema de transmisión o almacenamiento electrónico puede garantizar seguridad absoluta. Si identifica un posible incidente de seguridad o tiene preguntas sobre estas medidas, puede comunicarse con {{ companyInfo.email }}.
        </p>
      </section>

      <section class="bg-[#151515] border border-white/10 rounded-2xl p-6 md:p-8 space-y-4">
        <h2 class="text-2xl font-bold text-white flex items-center gap-3">
          <i class="fas fa-robot text-brand-red"></i>
          Asistente de inteligencia artificial
        </h2>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          El asistente usa Gemini de Google. Para clasificar una consulta envía el mensaje y las preguntas recientes del usuario; para responder una consulta operativa envía además un resumen mínimo de los datos autorizados. En conversaciones largas, también puede enviar un resumen breve de preguntas, resultados operativos y decisiones anteriores para resolver referencias, sin usar ese resumen como fuente de datos actuales. SISFUMI filtra del contexto operativo correos, teléfonos, direcciones e identificaciones y redacta algunos patrones comunes de correo, celular e identificación que detecta en el texto. No escriba información personal sensible que no sea necesaria.
        </p>
        <p class="text-gray-300 text-sm md:text-base leading-relaxed">
          Con el nivel gratuito de Gemini, Google indica que las solicitudes y respuestas pueden utilizarse para mejorar sus productos. Consulte las <a href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noopener noreferrer" class="text-brand-red hover:underline">condiciones vigentes de Gemini</a>. Las conversaciones del asistente se guardan en SISFUMI hasta que el usuario las elimine desde el historial. Esa eliminación borra la conversación de SISFUMI y no equivale a una solicitud de eliminación independiente ante Google.
        </p>
      </section>

      <!-- 6. DERECHOS ARCO -->
      <section class="bg-[#151515] border border-white/10 rounded-2xl p-6 md:p-8 space-y-4">
        <h2 class="text-2xl font-bold text-white flex items-center gap-3">
          <i class="fas fa-user-shield text-brand-red"></i>
          7. Derechos de los Titulares (Derechos ARCO)
        </h2>
        <ul class="list-disc list-inside space-y-2 text-sm text-gray-300 leading-relaxed">
          <li><strong>Conocer, actualizar y rectificar</strong> sus datos personales.</li>
          <li><strong>Solicitar prueba</strong> de la autorización otorgada.</li>
          <li><strong>Presentar quejas</strong> ante la Superintendencia de Industria y Comercio (SIC).</li>
          <li><strong>Revocar la autorización y/o solicitar la supresión</strong> del dato cuando corresponda.</li>
        </ul>
      </section>

      <!-- 7. PQR / CANAL HÁBEAS DATA -->
      <section class="space-y-4">
        <h2 class="text-2xl font-bold text-white flex items-center gap-3">
          <i class="fas fa-paper-plane text-brand-red"></i>
          8. Procedimiento para Consultas y Reclamos
        </h2>
        <div class="bg-black/50 p-6 rounded-xl border border-brand-red/30 text-center space-y-3">
          <div class="text-lg font-bold text-white">Canal Oficial de Hábeas Data</div>
          <a :href="`mailto:${companyInfo.email}`" class="text-brand-red font-bold text-xl hover:underline block">
            {{ companyInfo.email }}
          </a>
          <p class="text-xs text-gray-400">
            Tiempo máximo de respuesta: <strong>10 días hábiles</strong> para consultas y <strong>15 días hábiles</strong> para reclamos.
          </p>
        </div>
      </section>

      <!-- CTA -->
      <div class="bg-gradient-to-r from-gray-900 via-[#151515] to-gray-900 p-8 rounded-2xl border border-white/10 text-center space-y-4">
        <h3 class="text-xl font-bold text-white">¿Tienes dudas sobre cómo protegemos tus datos?</h3>
        <div class="flex flex-wrap justify-center gap-4 pt-2">
          <a :href="`mailto:${companyInfo.email}`" class="bg-brand-red hover:bg-brand-red-dark text-white text-sm px-6 py-3 rounded-xl font-bold transition-all">
            Contactar a Privacidad
          </a>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.bg-brand-red {
  background-color: #d60000;
}
.bg-brand-red-dark {
  background-color: #b00000;
}
.text-brand-red {
  color: #d60000;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease, transform 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: translateY(20px);
}
</style>
