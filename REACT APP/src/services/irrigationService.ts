import { initializeApp } from 'firebase/app';
import { getFirestore, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { SoilData } from './soilService';
import { WeatherData } from './weatherService';

// Firebase config
const firebaseConfig = {
  apiKey: "AIzaSyADfJxA7H_UxpWNkg7I-rWxh4Jxi4XVTbo",
  authDomain: "crop-prediction-30dbd.firebaseapp.com",
  databaseURL: "https://crop-prediction-30dbd-default-rtdb.firebaseio.com/",
  projectId: "crop-prediction-30dbd",
  storageBucket: "crop-prediction-30dbd.firebasestorage.app",
  messagingSenderId: "250652803822",
  appId: "1:250652803822:web:f6fa29ae44432f8fc1a9ff",
  measurementId: "G-HDNV9KTY5B"
};

// Initialize Firebase app and Firestore
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

export type IrrigationMode = 'manual' | 'automatic';
export type PumpStatus = 'on' | 'off' | 'error';

export interface IrrigationSettings {
  mode: IrrigationMode;
  pumpStatus: PumpStatus;
  lastUpdated: Date;
  autoDecisions: IrrigationDecision[];
}

export interface IrrigationDecision {
  shouldTurnOn: boolean;
  reason: string;
  confidence: number;
  timestamp: Date;
  soilMoisture: number;
  rainfall: number;
}

// Get current pump status
export const getPumpStatus = async (userId: string): Promise<PumpStatus> => {
  try {
    const irrigationDoc = await getDoc(doc(db, 'irrigation_settings', userId));
    
    if (!irrigationDoc.exists()) {
      // Initialize with default settings
      await initializeIrrigationSettings(userId);
      return 'off';
    }
    
    return irrigationDoc.data().pumpStatus || 'off';
  } catch (error) {
    console.error('Error getting pump status:', error);
    return 'error';
  }
};

// Set pump status
export const setPumpStatus = async (userId: string, status: PumpStatus): Promise<void> => {
  try {
    const irrigationRef = doc(db, 'irrigation_settings', userId);
    
    // Check if document exists first
    const irrigationDoc = await getDoc(irrigationRef);
    
    if (!irrigationDoc.exists()) {
      // Initialize the document first if it doesn't exist
      await initializeIrrigationSettings(userId);
    }
    
    // Now update the pump status
    await updateDoc(irrigationRef, {
      pumpStatus: status,
      lastUpdated: new Date()
    });

    console.log(`Pump status set to ${status} for user ${userId}`);
    
  } catch (error) {
    console.error('Error setting pump status:', error);
    throw new Error(`Failed to update pump status: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
};

// Get irrigation mode
export const getIrrigationMode = async (userId: string): Promise<IrrigationMode> => {
  try {
    const irrigationDoc = await getDoc(doc(db, 'irrigation_settings', userId));
    
    if (!irrigationDoc.exists()) {
      await initializeIrrigationSettings(userId);
      return 'manual';
    }
    
    return irrigationDoc.data().mode || 'manual';
  } catch (error) {
    console.error('Error getting irrigation mode:', error);
    return 'manual';
  }
};

// Set irrigation mode
export const setIrrigationMode = async (userId: string, mode: IrrigationMode): Promise<void> => {
  try {
    const irrigationRef = doc(db, 'irrigation_settings', userId);
    
    // Check if document exists first
    const irrigationDoc = await getDoc(irrigationRef);
    
    if (!irrigationDoc.exists()) {
      // Initialize the document first if it doesn't exist
      await initializeIrrigationSettings(userId);
    }
    
    // Now update the mode
    await updateDoc(irrigationRef, {
      mode: mode,
      lastUpdated: new Date()
    });
    
    console.log(`Irrigation mode set to ${mode} for user ${userId}`);
    
  } catch (error) {
    console.error('Error setting irrigation mode:', error);
    throw new Error(`Failed to update irrigation mode: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
};

// Initialize default irrigation settings
const initializeIrrigationSettings = async (userId: string): Promise<void> => {
  const defaultSettings: IrrigationSettings = {
    mode: 'manual',
    pumpStatus: 'off',
    lastUpdated: new Date(),
    autoDecisions: []
  };
  
  await setDoc(doc(db, 'irrigation_settings', userId), defaultSettings);
};

// ML model for pump decision making
export const makePumpDecision = async (
  soilData: SoilData, 
  weatherData: WeatherData
): Promise<IrrigationDecision> => {
  try {
    // Rule 1: If rainfall > 50mm, turn off pump
    if (weatherData.rainfall > 50) {
      return {
        shouldTurnOn: false,
        reason: `High rainfall detected (${weatherData.rainfall}mm > 50mm threshold). No irrigation needed.`,
        confidence: 0.95,
        timestamp: new Date(),
        soilMoisture: soilData.soil_moisture,
        rainfall: weatherData.rainfall
      };
    }

    // Rule 2: Use ML model for decision when rainfall <= 50mm
    const decision = await mlPumpDecision(soilData, weatherData);
    
    return {
      ...decision,
      timestamp: new Date(),
      soilMoisture: soilData.soil_moisture,
      rainfall: weatherData.rainfall
    };
    
  } catch (error) {
    console.error('Error making pump decision:', error);
    
    // Fallback decision based on simple soil moisture threshold
    const shouldTurnOn = soilData.soil_moisture < 30;
    return {
      shouldTurnOn,
      reason: `ML model unavailable. Using fallback: Soil moisture ${soilData.soil_moisture}% ${shouldTurnOn ? '<' : '>='} 30% threshold.`,
      confidence: 0.6,
      timestamp: new Date(),
      soilMoisture: soilData.soil_moisture,
      rainfall: weatherData.rainfall
    };
  }
};

// Simulated ML model (in production, this would call a real ML API)
const mlPumpDecision = async (
  soilData: SoilData, 
  weatherData: WeatherData
): Promise<Omit<IrrigationDecision, 'timestamp' | 'soilMoisture' | 'rainfall'>> => {
  
  // Simulate API call delay
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Simple ML-like decision logic (replace with actual ML model)
  const features = {
    soilMoisture: soilData.soil_moisture,
    temperature: weatherData.temperature,
    humidity: weatherData.humidity,
    rainfall: weatherData.rainfall,
    soilPh: soilData.soil_ph,
    nitrogen: soilData.nitrogen_level,
    phosphorus: soilData.phosphorus_level,
    potassium: soilData.potassium_level
  };
  
  // Calculate irrigation need score
  let irrigationScore = 0;
  let reasons: string[] = [];
  
  // Soil moisture factor (most important)
  if (features.soilMoisture < 20) {
    irrigationScore += 0.4;
    reasons.push(`Very low soil moisture (${features.soilMoisture}%)`);
  } else if (features.soilMoisture < 40) {
    irrigationScore += 0.2;
    reasons.push(`Low soil moisture (${features.soilMoisture}%)`);
  } else if (features.soilMoisture > 70) {
    irrigationScore -= 0.3;
    reasons.push(`High soil moisture (${features.soilMoisture}%)`);
  }
  
  // Temperature factor
  if (features.temperature > 30) {
    irrigationScore += 0.1;
    reasons.push(`High temperature (${features.temperature}°C)`);
  } else if (features.temperature < 15) {
    irrigationScore -= 0.1;
    reasons.push(`Low temperature (${features.temperature}°C)`);
  }
  
  // Humidity factor
  if (features.humidity < 40) {
    irrigationScore += 0.1;
    reasons.push(`Low humidity (${features.humidity}%)`);
  } else if (features.humidity > 80) {
    irrigationScore -= 0.1;
    reasons.push(`High humidity (${features.humidity}%)`);
  }
  
  // Recent rainfall factor
  if (features.rainfall > 20) {
    irrigationScore -= 0.2;
    reasons.push(`Recent rainfall (${features.rainfall}mm)`);
  } else if (features.rainfall > 10) {
    irrigationScore -= 0.1;
    reasons.push(`Light rainfall (${features.rainfall}mm)`);
  }
  
  // Soil nutrients (affect water uptake)
  if (features.nitrogen < 30 || features.phosphorus < 20 || features.potassium < 25) {
    irrigationScore += 0.05;
    reasons.push('Nutrient deficiency may require more water');
  }
  
  // pH factor
  if (features.soilPh < 6.0 || features.soilPh > 8.0) {
    irrigationScore += 0.05;
    reasons.push(`Suboptimal pH (${features.soilPh})`);
  }
  
  // Calculate final decision
  const shouldTurnOn = irrigationScore > 0.3;
  const confidence = Math.min(0.95, Math.max(0.5, Math.abs(irrigationScore) + 0.5));
  
  const reason = shouldTurnOn 
    ? `Irrigation recommended. Factors: ${reasons.join(', ')}. Score: ${irrigationScore.toFixed(2)}`
    : `No irrigation needed. Factors: ${reasons.join(', ')}. Score: ${irrigationScore.toFixed(2)}`;
  
  return {
    shouldTurnOn,
    reason,
    confidence
  };
};

// Get irrigation history
export const getIrrigationHistory = async (userId: string): Promise<IrrigationDecision[]> => {
  try {
    const irrigationDoc = await getDoc(doc(db, 'irrigation_settings', userId));
    
    if (!irrigationDoc.exists()) {
      return [];
    }
    
    return irrigationDoc.data().autoDecisions || [];
  } catch (error) {
    console.error('Error getting irrigation history:', error);
    return [];
  }
};

// Save irrigation decision to history
export const saveIrrigationDecision = async (userId: string, decision: IrrigationDecision): Promise<void> => {
  try {
    const irrigationRef = doc(db, 'irrigation_settings', userId);
    const irrigationDoc = await getDoc(irrigationRef);
    
    if (irrigationDoc.exists()) {
      const currentDecisions = irrigationDoc.data().autoDecisions || [];
      const updatedDecisions = [decision, ...currentDecisions].slice(0, 50); // Keep last 50 decisions
      
      await updateDoc(irrigationRef, {
        autoDecisions: updatedDecisions,
        lastUpdated: new Date()
      });
    }
    
  } catch (error) {
    console.error('Error saving irrigation decision:', error);
  }
};