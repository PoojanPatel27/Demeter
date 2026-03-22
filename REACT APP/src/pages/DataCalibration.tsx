import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useAuth } from '@/components/AuthContext';
import Navigation from '@/components/Navigation';
import { Header } from '@/components/Header';
import { useToast } from '@/components/ui/use-toast';
import { 
  Settings, 
  MapPin, 
  TestTube, 
  CheckCircle, 
  AlertTriangle, 
  Loader2,
  Thermometer,
  Droplets,
  Gauge,
  Leaf,
  Zap,
  FlaskConical,
  Sprout,
  CircleDot,
  TrendingUp,
  BarChart3
} from 'lucide-react';
import { getSoilConditions, type SoilCondition } from '@/lib/firebase';
import { DataCalibrationService, type CalibrationData, type CalibrationReadings } from '@/services/dataCalibrationService';

const DEVICE_ID = 'Device_0001';
const API_URL = "http://127.0.0.1:5000/predict-crop";
const API_URL_FOR_FERTILIZER = "http://127.0.0.1:5000/recommend-fertilizer";

interface WeatherData {
  temperature: number;
  rainfall: number;
  humidity: number;
}

const getWeatherData = async (): Promise<WeatherData> => {
  return {
    temperature: 25.5,
    rainfall: 15.2,
    humidity: 65,
  };
};

const DataCalibrationPage = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [predicting, setPredicting] = useState(false);

  // Calibration State
  const [areaType, setAreaType] = useState<'normal' | 'industrial'>('normal');
  const [calibrationStep, setCalibrationStep] = useState<'config' | 'normal-readings' | 'industrial-readings' | 'complete'>('config');
  const [calibrationData, setCalibrationData] = useState<CalibrationData | null>(null);
  const [normalReadings, setNormalReadings] = useState<CalibrationReadings | null>(null);
  const [industrialReadings, setIndustrialReadings] = useState<CalibrationReadings | null>(null);

  // Prediction Results
  const [recommendedCrops, setRecommendedCrops] = useState<string[]>([]);
  const [confidenceScores, setConfidenceScores] = useState<number[]>([]);
  const [recommendedFertilizer, setRecommendedFertilizer] = useState<string>('');
  const [weatherData, setWeatherData] = useState<WeatherData | null>(null);

  useEffect(() => {
    if (user?.id) {
      loadCalibrationData();
      loadWeatherData();
    }
  }, [user?.id]);

  const loadCalibrationData = async () => {
    if (!user?.id) return;
    
    try {
      const data = await DataCalibrationService.getCalibrationData(user.id);
      if (data) {
        setCalibrationData(data);
        setAreaType(data.areaType);
        if (data.isCalibrated) {
          setCalibrationStep('complete');
          setNormalReadings(data.normalReadings || null);
          setIndustrialReadings(data.industrialReadings || null);
        }
      }
    } catch (error) {
      console.error('Error loading calibration data:', error);
      toast({
        title: "Error",
        description: "Failed to load calibration data. Starting fresh.",
        variant: "destructive",
      });
    }
  };

  const loadWeatherData = async () => {
    try {
      const weather = await getWeatherData();
      setWeatherData(weather);
    } catch (error) {
      console.error('Error loading weather data:', error);
    }
  };

  const handleAreaTypeChange = (newAreaType: 'normal' | 'industrial') => {
    setAreaType(newAreaType);
    
    if (newAreaType === 'normal') {
      setCalibrationStep('complete');
      toast({
        title: "Normal Area Selected",
        description: "No calibration required for normal agricultural areas.",
        className: "bg-green-50 border-green-200"
      });
    } else {
      setCalibrationStep('normal-readings');
      toast({
        title: "Industrial Area Selected",
        description: "Calibration required. Start by taking baseline readings from a normal zone.",
        className: "bg-yellow-50 border-yellow-200"
      });
    }
  };

  const takeReadings = async (readingType: 'normal' | 'industrial') => {
    if (!user?.id) return;
    
    setCalibrating(true);
    try {
      let hasReceivedData = false;
      
      const unsubscribe = getSoilConditions(DEVICE_ID, (soil) => {
        if (soil && !hasReceivedData) {
          hasReceivedData = true;
          console.log(`📡 Received ${readingType} zone data from ${DEVICE_ID}:`, soil);
          
          const readings: CalibrationReadings = {
            moisture: soil.soil_moisture,
            ph: soil.soil_ph,
            temperature: soil.temperature,
            nitrogen: soil.nitrogen_level,
            phosphorus: soil.phosphorus_level,
            potassium: soil.potassium_level,
            humidity: soil.humidity
          };

          if (readingType === 'normal') {
            setNormalReadings(readings);
            setCalibrationStep('industrial-readings');
            toast({
              title: "Normal Zone Readings Captured",
              description: `Baseline readings saved from ${DEVICE_ID}. Move sensor to industrial zone and take readings.`,
              className: "bg-green-50 border-green-200"
            });
          } else {
            setIndustrialReadings(readings);
            toast({
              title: "Industrial Zone Readings Captured",
              description: `Industrial readings saved from ${DEVICE_ID}. Processing calibration...`,
              className: "bg-green-50 border-green-200"
            });
            // Perform calibration and show results
            performCalibration(normalReadings!, readings);
          }
          
          unsubscribe();
          setCalibrating(false);
        }
      });

      // Extended timeout with better error handling
      setTimeout(() => {
        if (!hasReceivedData) {
          unsubscribe();
          setCalibrating(false);
          
          toast({
            title: "Reading Timeout",
            description: `Could not capture ${readingType} zone readings from ${DEVICE_ID}. Please check sensor connection and try again.`,
            variant: "destructive"
          });
          
          console.error(`❌ Timeout waiting for ${readingType} readings from ${DEVICE_ID}`);
        }
      }, 15000); // Increased timeout to 15 seconds

    } catch (error) {
      console.error(`Error taking ${readingType} readings:`, error);
      toast({
        title: "Error",
        description: `Failed to capture ${readingType} zone readings from ${DEVICE_ID}.`,
        variant: "destructive"
      });
      setCalibrating(false);
    }
  };

  const performCalibration = async (normal: CalibrationReadings, industrial: CalibrationReadings) => {
    if (!user?.id || !weatherData) return;
    
    try {
      // Calculate differences: industrial - normal
      const differences = DataCalibrationService.calculateDifferences(normal, industrial);
      
      // Apply calibration: industrial - differences
      const calibrated = DataCalibrationService.applyCalibration(industrial, differences);
      
      // Create temporary calibration data (not saved to storage)
      const tempCalibrationData: CalibrationData = {
        areaType: 'industrial',
        normalReadings: normal,
        industrialReadings: industrial,
        calibratedData: calibrated,
        calibrationDifferences: differences,
        isCalibrated: true,
        calibrationDate: new Date().toISOString(),
        userId: user.id
      };
      
      // Set calibration data temporarily for prediction
      setCalibrationData(tempCalibrationData);
      setCalibrationStep('complete');
      
      toast({
        title: "Calibration Complete",
        description: "Running crop prediction with calibrated data...",
        className: "bg-green-50 border-green-200"
      });
      
      // Immediately run prediction with calibrated data
      await runPredictionWithCalibratedData(calibrated);
      
    } catch (error) {
      console.error('Error performing calibration:', error);
      toast({
        title: "Calibration Failed",
        description: "Could not complete calibration process.",
        variant: "destructive"
      });
    }
  };

  const runPredictionWithCalibratedData = async (calibratedData: CalibrationReadings) => {
    setPredicting(true);
    try {
      // Use calibrated data for prediction
      const soilDataForAPI = DataCalibrationService.convertToAPIFormat(
        calibratedData, 
        weatherData!.rainfall
      );
      
      console.log('🔧 Using calibrated soil data for immediate prediction');
      await makePredictionCall(soilDataForAPI);
      
    } catch (error) {
      console.error('Error running prediction with calibrated data:', error);
      toast({
        title: "Prediction Failed",
        description: "Could not generate crop recommendations with calibrated data.",
        variant: "destructive"
      });
    } finally {
      setPredicting(false);
    }
  };

  const runPrediction = async () => {
    if (!user?.id || !weatherData) return;
    
    setPredicting(true);
    try {
      let soilDataForAPI;
      
      if (areaType === 'industrial' && calibrationData?.isCalibrated && calibrationData.calibratedData) {
        // Use calibrated data for industrial areas
        soilDataForAPI = DataCalibrationService.convertToAPIFormat(
          calibrationData.calibratedData, 
          weatherData.rainfall
        );
        console.log('🔧 Using calibrated soil data for prediction');
      } else {
        // Use raw data for normal areas or uncalibrated industrial areas
        const unsubscribe = getSoilConditions(DEVICE_ID, async (soil) => {
          if (soil) {
            soilDataForAPI = {
              nitrogen: soil.nitrogen_level,
              phosphorus: soil.phosphorus_level,
              potassium: soil.potassium_level,
              temperature: soil.temperature,
              humidity: soil.humidity,
              ph: soil.soil_ph,
              rainfall: weatherData.rainfall,
            };
            console.log('📊 Using raw soil data for prediction');
            await makePredictionCall(soilDataForAPI);
            unsubscribe();
          }
        });
        return;
      }
      
      await makePredictionCall(soilDataForAPI);
      
    } catch (error) {
      console.error('Error running prediction:', error);
      toast({
        title: "Prediction Failed",
        description: "Could not generate crop recommendations.",
        variant: "destructive"
      });
    } finally {
      setPredicting(false);
    }
  };

  const makePredictionCall = async (requestData: any) => {
    try {
      // Crop prediction
      const cropResponse = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestData),
      });

      if (!cropResponse.ok) throw new Error(`Crop API Error: ${cropResponse.status}`);

      const cropData = await cropResponse.json();
      setRecommendedCrops(cropData.recommended_crops);
      setConfidenceScores(cropData.confidence);

      // Fertilizer prediction
      if (cropData.recommended_crops && cropData.recommended_crops.length > 0) {
        const fertilizerResponse = await fetch(API_URL_FOR_FERTILIZER, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...requestData,
            crop: cropData.recommended_crops[0].toLowerCase(),
          }),
        });

        if (fertilizerResponse.ok) {
          const fertilizerData = await fertilizerResponse.json();
          setRecommendedFertilizer(fertilizerData.recommended_fertilizer || 'No specific fertilizer recommended');
        }
      }

      toast({
        title: "Prediction Complete",
        description: `Generated recommendations using ${calibrationData?.isCalibrated ? 'calibrated' : 'raw'} data.`,
        className: "bg-green-50 border-green-200"
      });

    } catch (error) {
      console.error('Error making prediction call:', error);
      throw error;
    }
  };

  const resetCalibration = async () => {
    // Reset only temporary data (no storage operations)
    setCalibrationData(null);
    setAreaType('normal');
    setCalibrationStep('config');
    setNormalReadings(null);
    setIndustrialReadings(null);
    setRecommendedCrops([]);
    setConfidenceScores([]);
    setRecommendedFertilizer('');
    
    toast({
      title: "Calibration Reset",
      description: "Data calibration has been reset.",
      className: "bg-blue-50 border-blue-200"
    });
  };

  const getSoilHealthColor = (value: number, type: 'moisture' | 'ph' | 'temperature') => {
    switch (type) {
      case 'moisture':
        if (value < 30) return 'text-red-500';
        if (value < 60) return 'text-yellow-500';
        return 'text-green-500';
      case 'ph':
        if (value < 6.0 || value > 8.0) return 'text-red-500';
        if (value < 6.5 || value > 7.5) return 'text-yellow-500';
        return 'text-green-500';
      case 'temperature':
        if (value < 15 || value > 35) return 'text-red-500';
        if (value < 20 || value > 30) return 'text-yellow-500';
        return 'text-green-500';
      default:
        return 'text-gray-500';
    }
  };

  return (
    <div className="min-h-screen bg-background">
      
      <Header 
              pageName="Data Callibration" 
              userName={user?.email?.split('@')[0] || 'User'} 
            />
      
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        {/* Step 1: Area Configuration */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5" />
              Step 1: Area Configuration
            </CardTitle>
            <CardDescription>
              Select your area type to determine calibration requirements
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Select 
              value={areaType} 
              onValueChange={(value: 'normal' | 'industrial') => handleAreaTypeChange(value)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select area type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="normal">Normal Agricultural Area</SelectItem>
                <SelectItem value="industrial">Industrial/Urban Area</SelectItem>
              </SelectContent>
            </Select>

            {areaType === 'industrial' && (
              <Alert className="bg-yellow-50 border-yellow-200">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  <strong>Calibration Required:</strong> Industrial areas need calibration against a normal zone 
                  to ensure accurate predictions. Your device ({DEVICE_ID}) will first read normal area data, then industrial area data.
                </AlertDescription>
              </Alert>
            )}

            <div className="flex items-center gap-2">
              <Badge variant={areaType === 'industrial' ? "default" : "secondary"}>
                {areaType === 'industrial' ? 'Industrial Area' : 'Normal Area'}
              </Badge>
              {calibrationData?.isCalibrated && (
                <Badge variant="outline" className="bg-green-50 border-green-200 text-green-700">
                  Calibrated
                </Badge>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Step 2: Calibration Process */}
        {areaType === 'industrial' && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Settings className="h-5 w-5" />
                Step 2: Data Calibration Process
              </CardTitle>
              <CardDescription>
                Calibrate industrial readings against normal baseline
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {calibrationStep === 'normal-readings' && (
                <div className="space-y-4">
                  <Alert className="bg-blue-50 border-blue-200">
                    <TestTube className="h-4 w-4" />
                    <AlertDescription>
                      <strong>Step 1 - Normal Zone Reading:</strong> Position your sensor (Device {DEVICE_ID}) in a clean, normal agricultural area 
                      and capture baseline readings first.
                    </AlertDescription>
                  </Alert>
                  <div className="bg-gray-50 p-3 rounded-lg text-sm">
                    <div className="flex items-center gap-2 mb-2">
                      <CircleDot className="h-4 w-4 text-blue-500" />
                      <span className="font-medium">Using Device: {DEVICE_ID}</span>
                    </div>
                    <p className="text-gray-600">Same device will be used for both normal and industrial zone readings</p>
                  </div>
                  <Button
                    onClick={() => takeReadings('normal')}
                    disabled={calibrating}
                    className="w-full"
                  >
                    {calibrating ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Capturing Normal Zone Readings from {DEVICE_ID}...
                      </>
                    ) : (
                      <>
                        <FlaskConical className="h-4 w-4 mr-2" />
                        Take Normal Zone Readings ({DEVICE_ID})
                      </>
                    )}
                  </Button>
                </div>
              )}

              {calibrationStep === 'industrial-readings' && normalReadings && (
                <div className="space-y-4">
                  <Alert className="bg-green-50 border-green-200">
                    <CheckCircle className="h-4 w-4" />
                    <AlertDescription>
                      <strong>Step 2 - Industrial Zone Reading:</strong> Normal baseline captured from {DEVICE_ID}. 
                      Now move the SAME sensor to your industrial area and take readings for calibration.
                    </AlertDescription>
                  </Alert>

                  <div className="bg-gray-50 p-4 rounded-lg">
                    <h4 className="font-medium mb-3">Normal Zone Baseline from {DEVICE_ID}:</h4>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div className="text-sm">
                        <div className="text-gray-600">Moisture</div>
                        <div className={`font-bold ${getSoilHealthColor(normalReadings.moisture, 'moisture')}`}>
                          {normalReadings.moisture}%
                        </div>
                      </div>
                      <div className="text-sm">
                        <div className="text-gray-600">pH</div>
                        <div className={`font-bold ${getSoilHealthColor(normalReadings.ph, 'ph')}`}>
                          {normalReadings.ph}
                        </div>
                      </div>
                      <div className="text-sm">
                        <div className="text-gray-600">Temperature</div>
                        <div className={`font-bold ${getSoilHealthColor(normalReadings.temperature, 'temperature')}`}>
                          {normalReadings.temperature}°C
                        </div>
                      </div>
                      <div className="text-sm">
                        <div className="text-gray-600">N-P-K</div>
                        <div className="font-bold text-green-600">
                          {normalReadings.nitrogen}-{normalReadings.phosphorus}-{normalReadings.potassium}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="bg-yellow-50 p-3 rounded-lg text-sm border border-yellow-200">
                    <div className="flex items-center gap-2 mb-2">
                      <AlertTriangle className="h-4 w-4 text-yellow-600" />
                      <span className="font-medium text-yellow-800">Next: Move Same Device to Industrial Zone</span>
                    </div>
                    <p className="text-yellow-700">Move {DEVICE_ID} from normal area to industrial area, then click the button below</p>
                  </div>

                  <Button
                    onClick={() => takeReadings('industrial')}
                    disabled={calibrating}
                    className="w-full"
                  >
                    {calibrating ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Capturing Industrial Zone Readings from {DEVICE_ID}...
                      </>
                    ) : (
                      <>
                        <FlaskConical className="h-4 w-4 mr-2" />
                        Take Industrial Zone Readings (Same Device: {DEVICE_ID})
                      </>
                    )}
                  </Button>
                </div>
              )}

              {calibrationStep === 'complete' && calibrationData?.isCalibrated && (
                <div className="space-y-4">
                  <Alert className="bg-green-50 border-green-200">
                    <CheckCircle className="h-4 w-4" />
                    <AlertDescription>
                      <strong>Calibration Complete:</strong> Industrial data has been calibrated against normal baseline. 
                      Ready for accurate predictions.
                    </AlertDescription>
                  </Alert>

                  {calibrationData.calibratedData && (
                    <div className="bg-green-50 p-4 rounded-lg">
                      <h4 className="font-medium mb-3 text-green-800">Final Calibrated Dataset:</h4>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div className="text-sm">
                          <div className="text-gray-600">Moisture</div>
                          <div className={`font-bold ${getSoilHealthColor(calibrationData.calibratedData.moisture, 'moisture')}`}>
                            {calibrationData.calibratedData.moisture.toFixed(1)}%
                          </div>
                        </div>
                        <div className="text-sm">
                          <div className="text-gray-600">pH</div>
                          <div className={`font-bold ${getSoilHealthColor(calibrationData.calibratedData.ph, 'ph')}`}>
                            {calibrationData.calibratedData.ph.toFixed(1)}
                          </div>
                        </div>
                        <div className="text-sm">
                          <div className="text-gray-600">Temperature</div>
                          <div className={`font-bold ${getSoilHealthColor(calibrationData.calibratedData.temperature, 'temperature')}`}>
                            {calibrationData.calibratedData.temperature.toFixed(1)}°C
                          </div>
                        </div>
                        <div className="text-sm">
                          <div className="text-gray-600">N-P-K</div>
                          <div className="font-bold text-green-600">
                            {calibrationData.calibratedData.nitrogen.toFixed(0)}-{calibrationData.calibratedData.phosphorus.toFixed(0)}-{calibrationData.calibratedData.potassium.toFixed(0)}
                          </div>
                        </div>
                      </div>
                      
                      <div className="mt-4 p-3 bg-blue-50 rounded border border-blue-200">
                        <div className="flex items-center gap-2 mb-2">
                          <CheckCircle className="h-4 w-4 text-blue-600" />
                          <span className="font-medium text-blue-800">Prediction Complete!</span>
                        </div>
                        <p className="text-blue-700 text-sm">Used calibrated data for crop and fertilizer recommendations.</p>
                      </div>
                    </div>
                  )}

                  <Button
                    onClick={resetCalibration}
                    variant="outline"
                    className="w-full"
                  >
                    Reset Calibration
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Step 3: Crop Prediction */}
        {(calibrationStep === 'complete' || areaType === 'normal') && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Sprout className="h-5 w-5" />
                Step 3: Crop Prediction & Recommendations
              </CardTitle>
              <CardDescription>
                Generate crop recommendations using {calibrationData?.isCalibrated ? 'calibrated' : 'raw'} soil data
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button
                onClick={runPrediction}
                disabled={predicting}
                className="w-full"
                size="lg"
              >
                {predicting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Generating Predictions...
                  </>
                ) : (
                  <>
                    <TrendingUp className="h-4 w-4 mr-2" />
                    Run Crop Prediction
                  </>
                )}
              </Button>

              {recommendedCrops.length > 0 && (
                <div className="space-y-4">
                  <div className="bg-blue-50 p-4 rounded-lg">
                    <h4 className="font-medium mb-3 text-blue-800">Recommended Crops:</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {recommendedCrops.slice(0, 3).map((crop, index) => (
                        <div key={index} className="bg-white p-3 rounded border">
                          <div className="flex items-center justify-between">
                            <span className="font-medium capitalize">{crop}</span>
                            {confidenceScores[index] && (
                              <Badge variant="outline">
                                {Math.round(confidenceScores[index] * 100)}%
                              </Badge>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {recommendedFertilizer && (
                    <div className="bg-green-50 p-4 rounded-lg">
                      <h4 className="font-medium mb-2 text-green-800">Recommended Fertilizer:</h4>
                      <p className="text-green-700 capitalize">{recommendedFertilizer}</p>
                    </div>
                  )}

                  <div className="text-sm text-gray-600 bg-gray-50 p-3 rounded">
                    <strong>Data Source:</strong> {calibrationData?.isCalibrated 
                      ? `Calibrated data from industrial area (calibrated on ${new Date(calibrationData.calibrationDate || '').toLocaleDateString()})` 
                      : 'Raw sensor data from normal agricultural area'}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
};

export default DataCalibrationPage;