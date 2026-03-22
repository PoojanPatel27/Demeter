import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useAuth } from '@/components/AuthContext';
import Navigation from '@/components/Navigation';
import { Header } from '@/components/Header';
import { Droplets, Power, Settings, Gauge, Cloud, TrendingUp, AlertTriangle, CheckCircle } from 'lucide-react';
import { getSoilData, SoilData } from '@/services/soilService';
import { getWeatherData, WeatherData } from '@/services/weatherService';
import { getSoilConditions, type SoilCondition } from '@/lib/firebase';
import { ref, set, update, getDatabase } from 'firebase/database';
import { NotificationService } from '@/services/notificationService';
import { useToast } from '@/components/ui/use-toast';
import { 
  getPumpStatus, 
  setPumpStatus, 
  getIrrigationMode, 
  setIrrigationMode,
  IrrigationMode,
  PumpStatus,
  IrrigationDecision,
  makePumpDecision
} from '@/services/irrigationService';

interface IrrigationData {
  soilMoisture: number;
  rainfall: number;
  temperature: number;
  humidity: number;
  pumpStatus: PumpStatus;
  mode: IrrigationMode;
  lastUpdated: Date;
}

const DEVICE_ID = 'Device_0001'; // Same device ID as Dashboard1
const IRRIGATION_API_URL = "http://localhost:5001/predict-pump"; // ML API for pump prediction

// Weather data function similar to CropRecommendation.tsx
const getWeatherDataLocal = async (): Promise<WeatherData> => {
  // Using local weather function like CropRecommendation.tsx
  return {
    temperature: 25.5,
    rainfall: 15.2,
    humidity: 65,
  };
};

// Fallback irrigation decision logic (similar to CropRecommendation.tsx fallback)
const makeFallbackIrrigationDecision = async (soil: SoilCondition, weather: WeatherData): Promise<IrrigationDecision> => {
  // Simple fallback logic when ML API is not available
  let shouldTurnOn = false;
  let reason = "";

  if (weather.rainfall > 50) {
    shouldTurnOn = false;
    reason = `High rainfall detected (${weather.rainfall}mm > 50mm threshold). No irrigation needed.`;
  } else if (soil.soil_moisture < 30) {
    shouldTurnOn = true;
    reason = `Low soil moisture (${soil.soil_moisture}% < 30% threshold). Irrigation required.`;
  } else if (soil.soil_moisture > 70) {
    shouldTurnOn = false;
    reason = `High soil moisture (${soil.soil_moisture}% > 70% threshold). No irrigation needed.`;
  } else {
    // Use temperature and humidity for decision
    if (soil.temperature > 30 && soil.humidity < 50 && soil.soil_moisture < 50) {
      shouldTurnOn = true;
      reason = `Hot and dry conditions (${soil.temperature}°C, ${soil.humidity}% humidity, ${soil.soil_moisture}% moisture). Irrigation recommended.`;
    } else {
      shouldTurnOn = false;
      reason = `Moderate conditions (${soil.temperature}°C, ${soil.humidity}% humidity, ${soil.soil_moisture}% moisture). No irrigation needed.`;
    }
  }

  return {
    shouldTurnOn,
    reason: reason + " (Using fallback logic - API unavailable)",
    confidence: 0.7, // Lower confidence for fallback
    timestamp: new Date(),
    soilMoisture: soil.soil_moisture,
    rainfall: weather.rainfall
  };
};

// Update pump status in Firebase Realtime Database
const updatePumpStatusInRealtimeDB = async (status: PumpStatus) => {
  try {
    const database = getDatabase();
    
    // Update the specific device's pump status - using the same path as getSoilConditions
    const deviceRef = ref(database, `soil_conditions/${DEVICE_ID}`);
    
    // Convert status to number: on = 1, off = 0, error = 0
    const statusValue = status === 'on' ? 1 : 0;
    
    // Use update() to only modify pump_status key without affecting other data
    await update(deviceRef, { pump_status: statusValue });
    
    console.log(`Firebase Realtime DB updated: soil_conditions/${DEVICE_ID}/pump_status = ${statusValue} (${status}) - Other keys preserved`);
    
  } catch (error) {
    console.error('Error updating pump status in Firebase Realtime DB:', error);
    throw new Error(`Failed to update pump status in hardware: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
};

// Helper function to send toast notification for motor status
const sendMotorToastNotification = (
  toast: any,
  motorStatus: 'on' | 'off', 
  metadata: Record<string, any> = {}
) => {
  const notification = NotificationService.createMotorNotificationMessage(motorStatus, {
    ...metadata,
    deviceName: 'Irrigation Pump'
  });
  
  toast({
    title: notification.title,
    description: notification.message,
    duration: 5000,
    className: motorStatus === 'on' ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'
  });
};

const WaterIrrigation = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [irrigationData, setIrrigationData] = useState<IrrigationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoDecision, setAutoDecision] = useState<IrrigationDecision | null>(null);
  const [soilData, setSoilData] = useState<SoilCondition | null>(null);

  // Real-time data fetching using Firebase Realtime Database (like CropRecommendation.tsx)
  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    let isInitialized = false;

    const fetchData = async () => {
      if (!user?.id) return;

      try {
        setError(null);
        
        // Only show loading on initial load, not on data updates
        if (!isInitialized) {
          setLoading(true);
        }

        // Subscribe to real-time soil data from Firebase Realtime Database (same as CropRecommendation.tsx)
        unsubscribe = getSoilConditions(DEVICE_ID, async (soil) => {
          if (soil) {
            setSoilData(soil);

            // Get weather data using local function (like CropRecommendation.tsx)
            const weatherData = await getWeatherDataLocal();

            // Get pump status and mode from Firebase (only on initial load to avoid conflicts)
            let pumpStatus: PumpStatus = 'off';
            let mode: IrrigationMode = 'manual';

            if (!isInitialized || !irrigationData) {
              // Only fetch from Firestore on initial load
              [pumpStatus, mode] = await Promise.all([
                getPumpStatus(user.id),
                getIrrigationMode(user.id)
              ]);
            } else {
              // Use current state values to prevent conflicts
              pumpStatus = irrigationData.pumpStatus;
              mode = irrigationData.mode;
            }

            const newIrrigationData: IrrigationData = {
              soilMoisture: soil.soil_moisture,
              rainfall: weatherData.rainfall,
              temperature: soil.temperature, // Use temperature from soil sensor
              humidity: soil.humidity, // Use humidity from soil sensor
              pumpStatus: pumpStatus,
              mode: mode,
              lastUpdated: new Date()
            };

            setIrrigationData(newIrrigationData);
                
            // Only run ML logic on soil data changes in automatic mode, not on every render
            if (mode === 'automatic' && isInitialized) {
              try {
                const requestData = {
                  soil_moisture: soil.soil_moisture,
                  temperature: soil.temperature,
                  humidity: soil.humidity,
                  rainfall: weatherData.rainfall
                };

                // Debug logging for soil moisture 0 issue
                if (soil.soil_moisture <= 10) {
                  console.log('🚨 LOW MOISTURE DETECTED!');
                  console.log('Input to ML API:', requestData);
                }

                // Call ML API for pump prediction
                const response = await fetch(IRRIGATION_API_URL, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(requestData),
                });

                if (!response.ok) throw new Error(`Pump Prediction API Error: ${response.status}`);

                const mlResponse = await response.json();
                
                // Debug logging for soil moisture 0 issue
                if (soil.soil_moisture <= 10) {
                  console.log('🤖 ML API Response for low moisture:', mlResponse);
                  console.log('🔧 Model says pump should be:', mlResponse.pump_status);
                  if (mlResponse.pump_status === 'OFF') {
                    console.log('❌ WARNING: Model turned OFF pump with moisture =', soil.soil_moisture);
                  }
                }
                
                // Override ML model for extreme cases (very low moisture)
                let shouldTurnOn = mlResponse.pump_status === 'ON';
                let reason = `ML model prediction: ${mlResponse.pump_status} (confidence: ${mlResponse.prediction_value})`;
                
                // Safety override: Always turn ON pump if moisture is critically low (≤ 5%)
                if (soil.soil_moisture <= 5 && !shouldTurnOn) {
                  shouldTurnOn = true;
                  reason = `🚨 OVERRIDE: Critical moisture level (${soil.soil_moisture}%) - Force ON despite ML prediction of ${mlResponse.pump_status}`;
                  console.log('⚠️ OVERRIDING ML MODEL - Critical moisture detected!');
                }
                
                const decision: IrrigationDecision = {
                  shouldTurnOn,
                  reason,
                  confidence: mlResponse.prediction_value,
                  timestamp: new Date(),
                  soilMoisture: soil.soil_moisture,
                  rainfall: weatherData.rainfall
                };

                setAutoDecision(decision);
                
                // Apply the ML decision automatically only if it differs from current status
                if (decision.shouldTurnOn !== (pumpStatus === 'on')) {
                  const newPumpStatus = decision.shouldTurnOn ? 'on' : 'off';
                  await setPumpStatus(user.id, newPumpStatus);
                  await updatePumpStatusInRealtimeDB(newPumpStatus);
                  setIrrigationData(prev => prev ? { ...prev, pumpStatus: newPumpStatus } : null);
                  
                  // Send toast notification for automatic pump status change
                  sendMotorToastNotification(toast, newPumpStatus, {
                    mode: 'automatic',
                    reason: decision.reason,
                    confidence: decision.confidence,
                    soilMoisture: decision.soilMoisture,
                    rainfall: decision.rainfall
                  });
                }

              } catch (apiError) {
                console.error("Pump prediction API failed, using fallback logic:", apiError);
                
                // Fallback logic (same as CropRecommendation.tsx fallback pattern)
                const fallbackDecision = await makeFallbackIrrigationDecision(soil, weatherData);
                setAutoDecision(fallbackDecision);
                
                if (fallbackDecision.shouldTurnOn !== (pumpStatus === 'on')) {
                  const newPumpStatus = fallbackDecision.shouldTurnOn ? 'on' : 'off';
                  await setPumpStatus(user.id, newPumpStatus);
                  await updatePumpStatusInRealtimeDB(newPumpStatus);
                  setIrrigationData(prev => prev ? { ...prev, pumpStatus: newPumpStatus } : null);
                  
                  // Send toast notification for automatic pump status change (fallback)
                  sendMotorToastNotification(toast, newPumpStatus, {
                    mode: 'automatic_fallback',
                    reason: fallbackDecision.reason,
                    confidence: fallbackDecision.confidence,
                    soilMoisture: fallbackDecision.soilMoisture,
                    rainfall: fallbackDecision.rainfall
                  });
                }
              }
            }

            // Mark as initialized only after first successful load
            if (!isInitialized) {
              isInitialized = true;
              setLoading(false);
            }
          } else {
            setError('No soil sensor data available from ' + DEVICE_ID + '. Please check hardware connection.');
            if (!isInitialized) {
              setLoading(false);
            }
          }
        });

      } catch (err) {
        console.error('Error fetching irrigation data:', err);
        setError('Failed to fetch sensor/weather data. Please check hardware connections.');
        if (!isInitialized) {
          setLoading(false);
        }
      }
    };

    fetchData();

    // Cleanup function
    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [user?.id]); // Only depend on user ID, not the entire user object

  const handleModeChange = async (isAutomatic: boolean) => {
    if (!user?.id || updating) return;

    const currentMode = irrigationData?.mode;
    const newMode: IrrigationMode = isAutomatic ? 'automatic' : 'manual';
    
    // Don't proceed if mode hasn't actually changed
    if (currentMode === newMode) return;

    try {
      setUpdating(true);
      setError(null); // Clear any previous errors
      
      console.log('Changing irrigation mode from', currentMode, 'to:', newMode);
      
      // First, just change the mode - separate from ML logic
      await setIrrigationMode(user.id, newMode);
      
      // Update local state immediately for responsive UI
      setIrrigationData(prev => prev ? { ...prev, mode: newMode } : null);
      
      console.log('Mode changed successfully to:', newMode);

      // If switching to automatic mode, trigger ML decision separately to prevent blocking
      if (isAutomatic && irrigationData && soilData) {
        // Use setTimeout to separate ML logic from mode change UI update
        setTimeout(async () => {
          try {
            console.log('Starting automatic mode ML decision...');
            
            const weatherData = await getWeatherDataLocal();
            
            const requestData = {
              soil_moisture: soilData.soil_moisture,
              temperature: soilData.temperature,
              humidity: soilData.humidity,
              rainfall: weatherData.rainfall
            };

            console.log('Making ML API call with data:', requestData);

            // Call ML API for pump prediction
            const response = await fetch(IRRIGATION_API_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(requestData),
            });

            if (!response.ok) throw new Error(`Pump Prediction API Error: ${response.status}`);

            const mlResponse = await response.json();
            console.log('ML API response:', mlResponse);
            
            // Override ML model for extreme cases (very low moisture)
            let shouldTurnOn = mlResponse.pump_status === 'ON';
            let reason = `ML model prediction: ${mlResponse.pump_status} (confidence: ${mlResponse.prediction_value})`;
            
            // Safety override: Always turn ON pump if moisture is critically low (≤ 5%)
            if (soilData.soil_moisture <= 5 && !shouldTurnOn) {
              shouldTurnOn = true;
              reason = `🚨 OVERRIDE: Critical moisture level (${soilData.soil_moisture}%) - Force ON despite ML prediction of ${mlResponse.pump_status}`;
              console.log('⚠️ OVERRIDING ML MODEL - Critical moisture detected!');
            }
            
            const decision: IrrigationDecision = {
              shouldTurnOn,
              reason,
              confidence: mlResponse.prediction_value,
              timestamp: new Date(),
              soilMoisture: soilData.soil_moisture,
              rainfall: weatherData.rainfall
            };

            setAutoDecision(decision);
            
            // Apply pump decision only if it differs from current state
            const currentPumpStatus = irrigationData.pumpStatus;
            if (decision.shouldTurnOn !== (currentPumpStatus === 'on')) {
              const newPumpStatus = decision.shouldTurnOn ? 'on' : 'off';
              await setPumpStatus(user.id, newPumpStatus);
              await updatePumpStatusInRealtimeDB(newPumpStatus);
              setIrrigationData(prev => prev ? { ...prev, pumpStatus: newPumpStatus } : null);
              
              // Send toast notification for automatic mode pump status change
              sendMotorToastNotification(toast, newPumpStatus, {
                mode: 'automatic_mode_switch',
                reason: decision.reason,
                confidence: decision.confidence,
                soilMoisture: decision.soilMoisture,
                rainfall: decision.rainfall
              });
            }

          } catch (apiError) {
            console.error("ML API failed, using fallback:", apiError);
            
            // Use fallback logic if ML API fails
            try {
              const weatherData = await getWeatherDataLocal();
              const fallbackDecision = await makeFallbackIrrigationDecision(soilData, weatherData);
              console.log('Using fallback decision:', fallbackDecision);
              
              setAutoDecision(fallbackDecision);
              
              const currentPumpStatus = irrigationData.pumpStatus;
              if (fallbackDecision.shouldTurnOn !== (currentPumpStatus === 'on')) {
                const newPumpStatus = fallbackDecision.shouldTurnOn ? 'on' : 'off';
                await setPumpStatus(user.id, newPumpStatus);
                await updatePumpStatusInRealtimeDB(newPumpStatus);
                setIrrigationData(prev => prev ? { ...prev, pumpStatus: newPumpStatus } : null);
                
                // Send toast notification for fallback pump decision
                sendMotorToastNotification(toast, newPumpStatus, {
                  mode: 'automatic_fallback_mode_switch',
                  reason: fallbackDecision.reason,
                  confidence: fallbackDecision.confidence,
                  soilMoisture: fallbackDecision.soilMoisture,
                  rainfall: fallbackDecision.rainfall
                });
              }
            } catch (fallbackError) {
              console.error('Fallback logic also failed:', fallbackError);
              setError('Automatic mode enabled but AI decision failed. Please check manually.');
            }
          }
        }, 100); // Small delay to separate mode change from ML logic
      }
      
    } catch (err) {
      console.error('Error changing irrigation mode:', err);
      
      // More specific error messages
      if (err instanceof Error) {
        setError(`Failed to change irrigation mode: ${err.message}`);
      } else {
        setError('Failed to change irrigation mode. Please try again.');
      }
      
      // Revert the UI state if mode change failed
      setIrrigationData(prev => prev ? { ...prev, mode: currentMode || 'manual' } : null);
      
    } finally {
      setUpdating(false);
    }
  };

  const handleManualPumpToggle = async () => {
    if (!user?.id || !irrigationData || updating || irrigationData.mode === 'automatic') return;

    const currentStatus = irrigationData.pumpStatus;
    const newStatus: PumpStatus = currentStatus === 'on' ? 'off' : 'on';

    try {
      setUpdating(true);
      setError(null);
      
      console.log('Manual pump toggle:', currentStatus, '→', newStatus);
      
      // Update local state immediately for responsive UI
      setIrrigationData(prev => prev ? { ...prev, pumpStatus: newStatus } : null);
      
      // Update both Firestore (for app state) and Realtime DB (for hardware) in parallel
      await Promise.all([
        setPumpStatus(user.id, newStatus),
        updatePumpStatusInRealtimeDB(newStatus)
      ]);
      
      // Send toast notification for manual pump status change
      sendMotorToastNotification(toast, newStatus, {
        mode: 'manual',
        triggeredBy: 'user',
        soilMoisture: soilData?.soil_moisture,
        temperature: soilData?.temperature,
        humidity: soilData?.humidity
      });
      
      console.log('Pump status updated successfully in both databases');
      
    } catch (err) {
      console.error('Error toggling pump status:', err);
      setError(`Failed to toggle pump status: ${err instanceof Error ? err.message : 'Unknown error'}`);
      
      // Revert the UI state if update failed
      setIrrigationData(prev => prev ? { ...prev, pumpStatus: currentStatus } : null);
    } finally {
      setUpdating(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        
        
        <div className="flex items-center justify-center min-h-[50vh]">
          <div className="animate-spin h-8 w-8 border-2 border-primary border-t-transparent rounded-full"></div>
        </div>
      </div>
    );
  }

  const getPumpStatusColor = (status: PumpStatus) => {
    switch (status) {
      case 'on':
        return 'bg-green-500';
      case 'off':
        return 'bg-gray-500';
      case 'error':
        return 'bg-red-500';
      default:
        return 'bg-gray-500';
    }
  };

  const getPumpStatusIcon = (status: PumpStatus) => {
    switch (status) {
      case 'on':
        return <CheckCircle className="h-4 w-4" />;
      case 'off':
        return <Power className="h-4 w-4" />;
      case 'error':
        return <AlertTriangle className="h-4 w-4" />;
      default:
        return <Power className="h-4 w-4" />;
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Header 
        pageName="Irrigation Tracking" 
        userName={user?.email?.split('@')[0] || 'User'} 
      />
      
      
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-foreground mb-2">Water Irrigation Control</h1>
          <p className="text-muted-foreground">Manage your irrigation system manually or automatically using smart sensors and ML predictions</p>
        </div>

        {error && (
          <Alert className="mb-6 border-destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/* Current Status Overview */}
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Pump Status</p>
                  <div className="flex items-center space-x-2 mt-1">
                    <div className={`w-3 h-3 rounded-full ${getPumpStatusColor(irrigationData?.pumpStatus || 'off')}`} />
                    <span className="text-lg font-semibold capitalize">{irrigationData?.pumpStatus || 'Off'}</span>
                  </div>
                </div>
                {getPumpStatusIcon(irrigationData?.pumpStatus || 'off')}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Soil Moisture</p>
                  <p className="text-lg font-semibold">{irrigationData?.soilMoisture || 0}%</p>
                </div>
                <Gauge className="h-5 w-5 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Rainfall</p>
                  <p className="text-lg font-semibold">{irrigationData?.rainfall || 0} mm</p>
                </div>
                <Cloud className="h-5 w-5 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Mode</p>
                  <Badge variant={irrigationData?.mode === 'automatic' ? 'default' : 'secondary'}>
                    {irrigationData?.mode || 'Manual'}
                  </Badge>
                </div>
                <Settings className="h-5 w-5 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-8 lg:grid-cols-2">
          {/* Mode Selection */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Settings className="h-5 w-5" />
                <span>Irrigation Mode</span>
              </CardTitle>
              <CardDescription>
                Choose between manual control or automatic smart irrigation
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center space-x-4 mb-6">
                <span className={`text-sm ${irrigationData?.mode === 'manual' ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
                  Manual
                </span>
                <Switch
                  checked={irrigationData?.mode === 'automatic'}
                  onCheckedChange={handleModeChange}
                  disabled={updating}
                />
                <span className={`text-sm ${irrigationData?.mode === 'automatic' ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
                  Automatic
                </span>
              </div>

              {irrigationData?.mode === 'manual' && (
                <div className="space-y-4">
                  <h3 className="text-lg font-semibold">Manual Control</h3>
                  <p className="text-sm text-muted-foreground">
                    Manually turn the water pump on or off as needed
                  </p>
                  <Button
                    onClick={handleManualPumpToggle}
                    disabled={updating}
                    variant={irrigationData?.pumpStatus === 'on' ? 'destructive' : 'default'}
                    className="w-full"
                  >
                    <Power className="h-4 w-4 mr-2" />
                    {updating ? 'Updating...' : `Turn Pump ${irrigationData?.pumpStatus === 'on' ? 'OFF' : 'ON'}`}
                  </Button>
                </div>
              )}

              {irrigationData?.mode === 'automatic' && (
                <div className="space-y-4">
                  <h3 className="text-lg font-semibold">Automatic Control</h3>
                  <p className="text-sm text-muted-foreground">
                    System automatically controls irrigation based on sensor data and ML predictions
                  </p>
                  
                  {autoDecision && (
                    <Alert>
                      <TrendingUp className="h-4 w-4" />
                      <AlertDescription>
                        <strong>ML Decision:</strong> {autoDecision.shouldTurnOn ? 'Turn pump ON' : 'Turn pump OFF'}
                        <br />
                        <strong>Reason:</strong> {autoDecision.reason}
                        <br />
                        <strong>Confidence:</strong> {(autoDecision.confidence * 100).toFixed(1)}%
                        <br />
                        <strong>API Status:</strong> {autoDecision.reason.includes('fallback') ? 
                          <Badge variant="secondary" className="ml-1">Fallback Logic</Badge> : 
                          <Badge variant="default" className="ml-1">ML API Active</Badge>
                        }
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Sensor Data & Conditions */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Droplets className="h-5 w-5" />
                <span>Environmental Conditions</span>
                {soilData && (
                  <Badge variant="default" className="ml-2 bg-green-500">
                    Hardware Connected
                  </Badge>
                )}
              </CardTitle>
              <CardDescription>
                Real-time sensor data from {DEVICE_ID} and weather conditions
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Soil Moisture</label>
                    <div className="flex items-center space-x-2">
                      <div className="flex-1 bg-muted rounded-full h-2">
                        <div 
                          className="h-2 rounded-full bg-blue-500 transition-all duration-300"
                          style={{ width: `${Math.min((irrigationData?.soilMoisture || 0), 100)}%` }}
                        />
                      </div>
                      <span className="text-sm font-semibold">{irrigationData?.soilMoisture || 0}%</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Soil pH</label>
                    <p className="text-2xl font-bold">{soilData?.soil_ph.toFixed(1) || 0}</p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Temperature</label>
                    <p className="text-2xl font-bold">{irrigationData?.temperature || 0}°C</p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Humidity</label>
                    <p className="text-2xl font-bold">{irrigationData?.humidity || 0}%</p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Current Rainfall</label>
                    <p className="text-2xl font-bold">{irrigationData?.rainfall || 0} mm</p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Device ID</label>
                    <p className="text-sm font-mono text-muted-foreground">{DEVICE_ID}</p>
                  </div>
                </div>

                {/* Soil Nutrients Section */}
                {soilData && (
                  <div className="border-t pt-4">
                    <h4 className="font-medium mb-3">Soil Nutrients (Hardware Sensors)</h4>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="flex justify-between">
                        <span className="text-sm text-muted-foreground">Nitrogen (N):</span>
                        <span className="text-sm font-semibold">{soilData.nitrogen_level}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-sm text-muted-foreground">Phosphorus (P):</span>
                        <span className="text-sm font-semibold">{soilData.phosphorus_level}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-sm text-muted-foreground">Potassium (K):</span>
                        <span className="text-sm font-semibold">{soilData.potassium_level}</span>
                      </div>
                    </div>
                  </div>
                )}

                {irrigationData?.lastUpdated && (
                  <p className="text-xs text-muted-foreground">
                    Last updated: {irrigationData.lastUpdated.toLocaleTimeString()}
                  </p>
                )}

                {/* Automatic Mode Logic Display */}
                {irrigationData?.mode === 'automatic' && (
                  <Alert className="mt-4">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertDescription>
                      <strong>Automatic Logic:</strong>
                      <br />
                      • If rainfall {'>'} 50mm → Pump OFF
                      <br />
                      • If rainfall ≤ 50mm → ML model decides based on soil moisture and weather
                      <br />
                      • Current rainfall: {irrigationData?.rainfall || 0}mm {(irrigationData?.rainfall || 0) > 50 ? '(Pump will be OFF)' : '(Using ML model)'}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default WaterIrrigation;