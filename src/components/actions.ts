/**
 * Dialogs & action sheets. Native iOS uses the system ActionSheet / Alert;
 * the web/PWA build renders the same content in <DialogHost/> (Alert is a
 * no-op in react-native-web).
 */
import { ActionSheetIOS, Alert, Platform } from 'react-native';
import { openDialog } from './dialogStore';

export interface Action {
  label: string;
  onPress: () => void;
  destructive?: boolean;
}

export interface AlertButton {
  text: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
}

export function alert(title: string, message?: string, buttons: AlertButton[] = [{ text: 'OK' }]) {
  if (Platform.OS === 'web') openDialog({ title, message, buttons, sheet: false });
  else Alert.alert(title, message, buttons);
}

export function showActions(title: string, actions: Action[]) {
  if (Platform.OS === 'ios') {
    const destructiveIndex = actions.findIndex((a) => a.destructive);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: [...actions.map((a) => a.label), 'Anuluj'],
        cancelButtonIndex: actions.length,
        destructiveButtonIndex: destructiveIndex >= 0 ? destructiveIndex : undefined,
      },
      (i) => {
        if (i < actions.length) actions[i].onPress();
      },
    );
    return;
  }
  const buttons: AlertButton[] = [
    ...actions.map((a) => ({ text: a.label, onPress: a.onPress, style: a.destructive ? ('destructive' as const) : ('default' as const) })),
    { text: 'Anuluj', style: 'cancel' as const },
  ];
  if (Platform.OS === 'web') openDialog({ title, buttons, sheet: true });
  else Alert.alert(title, undefined, buttons);
}

export function confirm(title: string, message: string, confirmLabel: string, onConfirm: () => void) {
  alert(title, message, [
    { text: 'Anuluj', style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
}

export function showError(e: unknown, title = 'Coś poszło nie tak') {
  alert(title, e instanceof Error ? e.message : String(e));
}
