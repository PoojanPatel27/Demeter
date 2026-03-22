export interface MotorNotification {
  title: string;
  message: string;
  motorStatus: 'on' | 'off';
  metadata?: Record<string, any>;
  timestamp: Date;
}

export class NotificationService {
  // Create motor notification message
  static createMotorNotificationMessage(
    motorStatus: 'on' | 'off',
    metadata: Record<string, any> = {}
  ): MotorNotification {
    const deviceName = metadata.deviceName || 'Irrigation Motor';
    
    return {
      title: motorStatus === 'on' ? 'Motor Started' : 'Motor Stopped',
      message: `${deviceName} has been turned ${motorStatus.toUpperCase()}${metadata.mode ? ` (${metadata.mode} mode)` : ''}.${metadata.reason ? ` Reason: ${metadata.reason}` : ''}`,
      motorStatus,
      metadata,
      timestamp: new Date()
    };
  }

  // Get notification icon for motor status
  static getMotorIcon(motorStatus: 'on' | 'off'): string {
    return motorStatus === 'on' ? '💧' : '⏹️';
  }

  // Get priority color for notification styling
  static getPriorityColor(priority: string): string {
    switch (priority) {
      case 'high':
        return 'text-red-600 border-red-200 bg-red-50';
      case 'medium':
        return 'text-yellow-600 border-yellow-200 bg-yellow-50';
      case 'low':
        return 'text-green-600 border-green-200 bg-green-50';
      default:
        return 'text-gray-600 border-gray-200 bg-gray-50';
    }
  }
}