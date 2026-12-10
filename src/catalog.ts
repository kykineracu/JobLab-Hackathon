import { demoCase } from './demo-data'
import type { Case } from './contracts'

export const cases: Case[] = [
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
]
