import { useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';

interface UseGameSessionOptions {
  instanceId: number;
  onSessionEnd?: (playedMinutes: number) => void;
}

/**
 * Хук для отслеживания игровой сессии
 * Автоматически завершает сессию при закрытии процесса игры
 */
export function useGameSession({ instanceId, onSessionEnd }: UseGameSessionOptions) {
  const intervalRef = useRef<number | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const startSession = async () => {
    try {
      await invoke('start_play_session', { instanceId: instanceId.toString() });
      console.log(`⏱️ Started session tracking for instance ${instanceId}`);

      // Периодически проверяем статус сессии
      intervalRef.current = window.setInterval(async () => {
        try {
          const sessionTime = await invoke('get_play_session_time', {
            instanceId: instanceId.toString(),
          }) as number;

          // Если сессия не активна, завершаем отслеживание
          if (sessionTime === 0) {
            await endSession();
          }
        } catch (err) {
          console.error('Error checking session:', err);
        }
      }, 10000); // Проверяем каждые 10 секунд

      // Обработчик закрытия окна
      const handleBeforeUnload = async () => {
        await endSession();
      };

      window.addEventListener('beforeunload', handleBeforeUnload);

      // Сохраняем функцию очистки
      cleanupRef.current = () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        window.removeEventListener('beforeunload', handleBeforeUnload);
      };

      // Автоматически завершаем через 6 часов (максимальная сессия)
      setTimeout(async () => {
        await endSession();
      }, 6 * 60 * 60 * 1000);

    } catch (err) {
      console.error('Error starting session:', err);
    }
  };

  const endSession = async () => {
    try {
      const playedMinutes = await invoke('end_play_session', {
        instanceId: instanceId.toString(),
      }) as number;

      console.log(`⏱️ Session ended for instance ${instanceId}: ${playedMinutes} minutes`);

      if (playedMinutes > 0 && onSessionEnd) {
        onSessionEnd(playedMinutes);
      }

      // Очищаем интервал и обработчики
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
    } catch (err) {
      console.error('Error ending session:', err);
    }
  };

  // Очистка при размонтировании компонента
  useEffect(() => {
    return () => {
      if (cleanupRef.current) {
        cleanupRef.current();
      }
    };
  }, []);

  return { startSession, endSession };
}
