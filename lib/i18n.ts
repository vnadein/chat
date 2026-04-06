export type Locale = 'en' | 'ru';

export const translations = {
  en: {
    'app.title': 'Jimmix Messenger',
    'app.description': 'Secure P2P Messaging',
    'chat.placeholder': 'Message...',
    'chat.connect': 'Connect to start chatting',
    'chat.encrypted': 'Connected · Encrypted',
    'chat.offline': 'Offline',
    'chat.connecting': 'Connecting…',
    'chat.connect_btn': 'Connect',
    'chat.not_connected': 'Not connected to this peer.',
    'chat.establishing': 'Establishing encrypted connection…',
    'chat.e2ee': 'E2EE',
    'chat.recording': 'Recording',
    'chat.send': 'Send',
    'chat.voice': 'Voice message',
    'chat.reply.you': 'You',
    'chat.reply.voice': 'Voice message',
    'chat.reply.photo': 'Photo',
    'chat.deleted': 'This message was deleted',
    'chat.edited': '(edited)',
    'chat.pinned': 'Pinned Messages',
    'chat.empty.title': 'Messages are end-to-end encrypted',
    'chat.empty.desc': 'No one outside this chat can read your messages, not even Jimmix.',
    'sidebar.online': 'Online',
    'sidebar.offline': 'Offline',
    'sidebar.search': 'Search contacts...',
    'sidebar.profile': 'Profile Settings',
    'sidebar.add_contact': 'Add Contact',
    'sidebar.create_group': 'Create Group',
    'sidebar.copy_id': 'Copy ID',
    'sidebar.sign_out': 'Sign Out',
    'onboarding.title': 'Welcome to Jimmix',
    'onboarding.create': 'Create Account',
    'onboarding.signin': 'Sign In',
    'onboarding.import': 'Import from device',
    'onboarding.recover': 'Recover via friends',
  },
  ru: {
    'app.title': 'Jimmix Мессенджер',
    'app.description': 'Безопасный P2P Мессенджер',
    'chat.placeholder': 'Сообщение...',
    'chat.connect': 'Подключитесь, чтобы начать чат',
    'chat.encrypted': 'Подключено · Зашифровано',
    'chat.offline': 'Не в сети',
    'chat.connecting': 'Подключение…',
    'chat.connect_btn': 'Подключиться',
    'chat.not_connected': 'Нет соединения с этим контактом.',
    'chat.establishing': 'Установка защищенного соединения…',
    'chat.e2ee': 'E2EE',
    'chat.recording': 'Запись',
    'chat.send': 'Отправить',
    'chat.voice': 'Голосовое сообщение',
    'chat.reply.you': 'Вы',
    'chat.reply.voice': 'Голосовое сообщение',
    'chat.reply.photo': 'Фото',
    'chat.deleted': 'Сообщение удалено',
    'chat.edited': '(изменено)',
    'chat.pinned': 'Закрепленные сообщения',
    'chat.empty.title': 'Сообщения защищены сквозным шифрованием',
    'chat.empty.desc': 'Никто за пределами этого чата не может читать ваши сообщения, даже Jimmix.',
    'sidebar.online': 'В сети',
    'sidebar.offline': 'Не в сети',
    'sidebar.search': 'Поиск контактов...',
    'sidebar.profile': 'Настройки профиля',
    'sidebar.add_contact': 'Добавить контакт',
    'sidebar.create_group': 'Создать группу',
    'sidebar.copy_id': 'Копировать ID',
    'sidebar.sign_out': 'Выйти',
    'onboarding.title': 'Добро пожаловать в Jimmix',
    'onboarding.create': 'Создать аккаунт',
    'onboarding.signin': 'Войти',
    'onboarding.import': 'Импорт с устройства',
    'onboarding.recover': 'Восстановить через друзей',
  },
};

import { useState, useEffect } from 'react';

export function useTranslation() {
  const [locale, setLocale] = useState<Locale>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('jimmix_locale') as Locale) || 'ru';
    }
    return 'ru';
  });

  useEffect(() => {
    localStorage.setItem('jimmix_locale', locale);
  }, [locale]);

  const t = (key: string): string => {
    return translations[locale][key as keyof typeof translations['en']] || key;
  };

  return { t, locale, setLocale };
}
