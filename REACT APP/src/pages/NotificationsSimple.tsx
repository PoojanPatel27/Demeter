import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/components/AuthContext';
import Navigation from '@/components/Navigation';
import { Header } from '@/components/Header';
import { Bell } from 'lucide-react';

const Notifications = () => {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-background">
      <Header pageName="Notifications" userName={user?.email || ''} />
      <Navigation />
      
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-4">
                <Bell className="h-8 w-8 text-primary" />
                <div>
                  <h1 className="text-3xl font-bold">Notifications</h1>
                  <p className="text-muted-foreground">Real-time motor notifications are shown as toast messages</p>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-center text-muted-foreground py-12">
                Motor on/off notifications are now displayed as toast messages in the bottom-right corner when events occur.
                <br />
                No database storage is used - notifications appear in real-time only.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default Notifications;