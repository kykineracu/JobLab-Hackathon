import { companyCatalog } from './company-catalog'
import { demoFormat } from './answer-formats'
import lessonCases from './lesson-cases.json'
import { demoCase } from './demo-data'
import type { Case } from './contracts'

const catalog: Case[] = [
  demoCase,
  {
    id: 'case-delivery-screen', slug: 'delivery-screen', title: 'Спроектируйте экран отслеживания заказа',
    companyName: 'Учебный кейс', role: 'UX-дизайнер', durationMinutes: 30,
    brief: 'Покупатели не понимают, когда ждать курьера. Опишите экран, на котором можно узнать статус заказа и время доставки.',
    materials: [{ id: 'interviews', title: 'Заметки из интервью', content: 'Покупатели хотят знать, передан ли заказ курьеру и можно ли изменить адрес. Служба доставки обновляет прогноз каждые 10 минут.' }],
    answerFormat: { kind: 'text', instructions: 'Опишите порядок блоков на экране и текст для случая, когда курьер опаздывает.' },
  },
  {
    id: 'case-appointment', slug: 'appointment', title: 'Предложите, как сократить пропуски записей',
    companyName: 'Учебный кейс', role: 'Маркетолог', durationMinutes: 20,
    brief: 'Клиенты записываются на консультации, но часть из них не приходит. Подготовьте напоминание и план проверки.',
    materials: [{ id: 'attendance', title: 'Записи за неделю', content: 'Из 80 записавшихся клиентов 18 не пришли. Сейчас уведомление приходит только сразу после записи.' }],
    answerFormat: { kind: 'text', instructions: 'Напишите текст и время отправки напоминания. Укажите, как измерите эффект.' },
  },
  {
    id: "case-mobile-funnel",
    slug: "mobile-funnel",
    title: "Найдите узкое место в мобильной воронке заказа",
    companyName: "Учебный кейс",
    role: "Маркетолог",
    durationMinutes: 25,
    brief: "Мобильный магазин хочет увеличить число оплаченных заказов. Команда может проверить только одно изменение за следующую неделю.\n\nКакое изменение стоит проверить первым, чтобы увеличить долю оплаченных заказов?",
    materials: [
      {
        id: "funnel",
        title: "Мобильная воронка за 7 дней",
        content: "Открыли карточку товара — 1 200 пользователей.\nДобавили товар в корзину — 600.\nНачали оформление — 420.\nОплатили заказ — 126.\n\nСчётчики показывают уникальных пользователей, прошедших шаги по порядку."
      },
      {
        id: "signals",
        title: "Наблюдения команды",
        content: "Стоимость доставки впервые появляется после ввода адреса. В мобильном чате поддержки 18 из 25 обращений об оформлении касались стоимости доставки. Причина ухода остальных пользователей неизвестна."
      }
    ],
    answerFormat: {
      kind: "text",
      instructions: "В 4–6 предложениях укажите переход с наименьшей конверсией и покажите расчёт. Предложите одно изменение, опишите контрольную и тестовую группы и назовите метрику успеха с её знаменателем."
    }
  },
  {
    id: "case-delivery-price",
    slug: "delivery-price",
    title: "Рассчитайте стоимость доставки в JavaScript",
    companyName: "Учебный кейс",
    role: "JavaScript-разработчик",
    durationMinutes: 20,
    brief: "Учебный интернет-магазин показывает стоимость доставки перед оплатой. Заготовка функции уже есть, тарифы приведены ниже.\n\nКак реализовать calculateDelivery, чтобы она вернула правильную стоимость на границах тарифов?",
    materials: [
      {
        id: "pricing",
        title: "Тарифы в сомах",
        content: "До 3 км включительно — 100 сомов.\nСвыше 3 км — 100 сомов плюс 20 сомов за каждый начатый километр сверх 3 км.\nПри сумме заказа от 1 500 сомов включительно доставка бесплатна.\nСумма и расстояние — конечные неотрицательные числа. Расстояние может быть дробным."
      },
      {
        id: "starter",
        title: "Заготовка функции",
        format: "code",
        content: "function calculateDelivery(orderTotal, distanceKm) {\n  // Верните стоимость доставки в сомах.\n}"
      }
    ],
    answerFormat: {
      kind: "text",
      instructions: "Приведите код функции без библиотек. Покажите ожидаемые результаты для вызовов (1000, 3), (1000, 3.1) и (1500, 4) и кратко объясните округление."
    }
  },
  ...lessonCases.map(({ materials, answerInstructions, ...item }): Case => ({
    ...item,
    materials: materials.map(({ format, ...material }) => format === 'code' ? { ...material, format } : material),
    answerFormat: { kind: 'text', instructions: answerInstructions },
  })),
]

const trainingCases = catalog.map((item): Case => {
  const withSource: Case = { ...item, sourceKind: 'training', acceptingSubmissions: true, expectedResult: item.answerFormat.instructions }
  const format = demoFormat[item.slug as keyof typeof demoFormat]
  if (format) return { ...withSource, expectedResult: format[1], answerFormat: { ...item.answerFormat, kind: format[0] } }
  const expectedResult = item.slug === 'repeat-orders' ? 'Сравнение долей повторных заказов и гипотеза для проверки'
    : item.slug === 'mobile-funnel' ? 'Расчёт конверсии, изменение для проверки и метрика успеха' : undefined
  return { ...withSource, expectedResult: expectedResult ?? withSource.expectedResult }
})

export const cases = [...companyCatalog, ...trainingCases]
