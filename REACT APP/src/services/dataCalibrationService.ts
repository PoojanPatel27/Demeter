import { ref, get, set, getDatabase } from 'firebase/database';

export interface CalibrationReadings {
  moisture: number;
  ph: number;
  ec: number;
  temperature: number;
  nitrogen: number;
  phosphorus: number;
  potassium: number;
  humidity: number;
}

export interface CalibrationData {
  areaType: 'normal' | 'industrial';
  normalReadings?: CalibrationReadings;
  industrialReadings?: CalibrationReadings;
  calibratedData?: CalibrationReadings;
  calibrationDifferences?: CalibrationReadings;
  isCalibrated: boolean;
  calibrationDate?: string;
  userId: string;
}

export class DataCalibrationService {
  private static getCalibrationPath(userId: string) {
    return `data_calibration/${userId}`;
  }

  /**
   * Get calibration data for user
   */
  static async getCalibrationData(userId: string): Promise<CalibrationData | null> {
    try {
      const database = getDatabase();
      const calibrationRef = ref(database, this.getCalibrationPath(userId));
      const snapshot = await get(calibrationRef);
      
      if (snapshot.exists()) {
        return snapshot.val();
      }
      
      return null;
    } catch (error) {
      console.error('Error getting calibration data:', error);
      return null;
    }
  }

  /**
   * Save calibration data
   */
  static async saveCalibrationData(userId: string, data: CalibrationData): Promise<boolean> {
    try {
      const database = getDatabase();
      const calibrationRef = ref(database, this.getCalibrationPath(userId));
      await set(calibrationRef, { ...data, userId });
      return true;
    } catch (error) {
      console.error('Error saving calibration data:', error);
      return false;
    }
  }

  /**
   * Calculate calibration differences
   * Formula: difference = industrial_reading - normal_reading
   */
  static calculateDifferences(
    normalReadings: CalibrationReadings, 
    industrialReadings: CalibrationReadings
  ): CalibrationReadings {
    return {
      moisture: industrialReadings.moisture - normalReadings.moisture,
      ph: industrialReadings.ph - normalReadings.ph,
      ec: industrialReadings.ec - normalReadings.ec,
      temperature: industrialReadings.temperature - normalReadings.temperature,
      nitrogen: industrialReadings.nitrogen - normalReadings.nitrogen,
      phosphorus: industrialReadings.phosphorus - normalReadings.phosphorus,
      potassium: industrialReadings.potassium - normalReadings.potassium,
      humidity: industrialReadings.humidity - normalReadings.humidity,
    };
  }

  /**
   * Apply calibration to industrial readings
   * Formula: calibrated_value = industrial_value - difference
   */
  static applyCalibration(
    industrialReadings: CalibrationReadings,
    differences: CalibrationReadings
  ): CalibrationReadings {
    return {
      moisture: Math.max(0, Math.min(100, industrialReadings.moisture - differences.moisture)),
      ph: Math.max(0, Math.min(14, industrialReadings.ph - differences.ph)),
      ec: Math.max(0, industrialReadings.ec - differences.ec),
      temperature: industrialReadings.temperature - differences.temperature,
      nitrogen: Math.max(0, industrialReadings.nitrogen - differences.nitrogen),
      phosphorus: Math.max(0, industrialReadings.phosphorus - differences.phosphorus),
      potassium: Math.max(0, industrialReadings.potassium - differences.potassium),
      humidity: Math.max(0, Math.min(100, industrialReadings.humidity - differences.humidity)),
    };
  }

  /**
   * Get final soil data for predictions (calibrated or raw)
   */
  static async getFinalSoilData(userId: string): Promise<CalibrationReadings | null> {
    try {
      const calibrationData = await this.getCalibrationData(userId);
      
      if (calibrationData?.isCalibrated && calibrationData.calibratedData) {
        console.log('🔧 Using calibrated soil data for predictions');
        return calibrationData.calibratedData;
      }
      
      return null;
    } catch (error) {
      console.error('Error getting final soil data:', error);
      return null;
    }
  }

  /**
   * Reset calibration
   */
  static async resetCalibration(userId: string): Promise<boolean> {
    try {
      const database = getDatabase();
      const calibrationRef = ref(database, this.getCalibrationPath(userId));
      await set(calibrationRef, null);
      return true;
    } catch (error) {
      console.error('Error resetting calibration:', error);
      return false;
    }
  }

  /**
   * Convert calibration readings to API format
   */
  static convertToAPIFormat(readings: CalibrationReadings, rainfall: number = 0) {
    return {
      nitrogen: readings.nitrogen,
      phosphorus: readings.phosphorus,
      potassium: readings.potassium,
      temperature: readings.temperature,
      humidity: readings.humidity,
      ph: readings.ph,
      rainfall: rainfall,
    };
  }
}

export default DataCalibrationService;